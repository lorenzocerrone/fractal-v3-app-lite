<script>
	// The parameters of a step or of a scan, from the JSON Schema of the task: a widget
	// for each one (`lib/params/`), and under the field that changed last the cost of
	// the next run, read from the preview of the draft.
	import { flow, edited } from './stores/workflow.svelte.js';
	import Field from './params/Field.svelte';
	import { nextRun, costLine } from './params/cost.js';
	import { PARAMS } from './words.js';

	// `readonly`: the form shows what the task takes, and changes nothing: each field
	// holds its default, and the description of each parameter is in view.
	// `idPrefix`: for a page with more than one form.
	let { schema, values, readable = [], readonly = false, idPrefix = '' } = $props();

	const properties = $derived(Object.entries(schema?.properties || {}));
	const required = $derived(new Set(schema?.required || []));
	const unknown = $derived(Object.keys(values).filter((name) => !(schema?.properties || {})[name]));

	// The field that changed last, and the next run of the draft after it.
	let last = $state(null);
	const cost = $derived(last ? nextRun(flow.draft?.steps, flow.preview) : null);
	const costText = $derived(!last ? '' : flow.stale || !cost ? PARAMS.pending : costLine(cost));

	function changed(name) {
		if (readonly) return;
		last = name;
		edited();
	}

	function remove(name) {
		if (readonly) return;
		delete values[name];
		edited();
	}
</script>

{#if properties.length === 0 && unknown.length === 0}
	<span class="muted small">{PARAMS.noParameters}</span>
{/if}
<div class="form">
	{#each properties as [name, property] (name)}
		<Field
			{name}
			{property}
			root={schema}
			{values}
			required={required.has(name)}
			{readonly}
			id="{idPrefix}p-{name}"
			onchange={changed}
			cost={name === last ? costText : ''}
			costTitle={name === last ? (cost?.refused || []).join('\n') : ''}
			costJobs={name === last && !flow.stale ? (cost && !cost.refused ? cost.jobs : null) : null}
		/>
	{/each}
	{#each unknown as name}
		<label for="{idPrefix}u-{name}" class="unknown">{name}</label>
		<div class="row">
			<span class="mono" id="{idPrefix}u-{name}">{JSON.stringify(values[name])}</span>
			<span class="chip refuse">{PARAMS.notInSchema}</span>
			<button class="quiet" title={PARAMS.remove} aria-label="{PARAMS.remove} {name}" onclick={() => remove(name)}>×</button>
		</div>
	{/each}
</div>
{#if readable.length}
	<div class="muted small readable">
		{PARAMS.readable}
		{#each readable as name, index}{index ? ', ' : ''}<code>{'{' + name + '}'}</code>{/each}
	</div>
{/if}

<style>
	.form {
		display: grid;
		grid-template-columns: max-content 1fr;
		gap: 8px 12px;
		align-items: start;
	}
	.unknown {
		color: var(--refuse);
	}
	.readable {
		margin-top: 8px;
	}
	code {
		font-family: var(--mono);
		font-size: var(--text-xs);
	}
</style>
