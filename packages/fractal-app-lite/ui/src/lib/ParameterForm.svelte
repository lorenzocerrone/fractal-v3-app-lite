<script>
	// The parameters of a step or of a scan, from the JSON Schema of the task.
	import { edited } from './stores/workflow.svelte.js';

	let { schema, values, readable = [] } = $props();

	const properties = $derived(Object.entries(schema?.properties || {}));
	const required = $derived(new Set(schema?.required || []));
	const unknown = $derived(
		Object.keys(values).filter((name) => !(schema?.properties || {})[name])
	);
	const kind = (property) =>
		property.enum ? 'enum' : ['string', 'number', 'integer', 'boolean'].includes(property.type) ? property.type : 'json';

	function set(name, value) {
		if (value === undefined || value === '') {
			if (required.has(name) && value === '') values[name] = '';
			else delete values[name];
		} else values[name] = value;
		edited();
	}

	function setJson(name, text) {
		if (text.trim() === '') return set(name, undefined);
		try {
			set(name, JSON.parse(text));
		} catch {
			// Not JSON yet: the value stays as it is.
		}
	}
</script>

{#if properties.length === 0 && unknown.length === 0}
	<span class="muted small">no parameter</span>
{/if}
<div class="form">
	{#each properties as [name, property]}
		<label for="p-{name}" title={property.description || ''}
			>{name}{#if required.has(name)}<span class="star">*</span>{/if}</label
		>
		<div class="row">
			{#if kind(property) === 'boolean'}
				<input
					id="p-{name}"
					type="checkbox"
					checked={values[name] ?? property.default ?? false}
					onchange={(event) => set(name, event.target.checked)}
				/>
			{:else if kind(property) === 'enum'}
				<!-- A select gives a text: the value is the option of the schema with that
				     text, so that an option that is a number stays a number. -->
				<select
					id="p-{name}"
					value={String(values[name] ?? '')}
					onchange={(event) =>
						set(
							name,
							property.enum.find((option) => String(option) === event.target.value)
						)}
				>
					{#if !required.has(name)}<option value=""></option>{/if}
					{#each property.enum as option}<option>{option}</option>{/each}
				</select>
			{:else if kind(property) === 'string'}
				<input
					id="p-{name}"
					value={values[name] ?? ''}
					placeholder={property.default ?? ''}
					onchange={(event) => set(name, event.target.value)}
				/>
			{:else if kind(property) === 'json'}
				<input
					id="p-{name}"
					class="mono"
					value={values[name] === undefined ? '' : JSON.stringify(values[name])}
					placeholder="JSON"
					onchange={(event) => setJson(name, event.target.value)}
				/>
			{:else}
				<input
					id="p-{name}"
					type="number"
					step={kind(property) === 'integer' ? 1 : 'any'}
					value={values[name] ?? ''}
					placeholder={property.default ?? ''}
					onchange={(event) =>
						set(name, event.target.value === '' ? undefined : Number(event.target.value))}
				/>
			{/if}
			{#if property.default !== undefined && values[name] === undefined}
				<span class="muted small">default {JSON.stringify(property.default)}</span>
			{/if}
		</div>
	{/each}
	{#each unknown as name}
		<label for="u-{name}" class="unknown">{name}</label>
		<div class="row">
			<span class="mono">{JSON.stringify(values[name])}</span>
			<span class="chip refuse">not in the schema</span>
			<button class="quiet" onclick={() => set(name, undefined)}>×</button>
		</div>
	{/each}
</div>
{#if readable.length}
	<div class="muted small readable">
		a template of an output can read {#each readable as name, index}{index ? ', ' : ''}<code
				>{'{' + name + '}'}</code
			>{/each}
	</div>
{/if}

<style>
	.form {
		display: grid;
		grid-template-columns: max-content 1fr;
		gap: 4px 10px;
		align-items: center;
	}
	label {
		color: var(--muted);
	}
	.star {
		color: var(--refuse);
	}
	.unknown {
		color: var(--refuse);
	}
	.readable {
		margin-top: 6px;
	}
	code {
		font-family: var(--mono);
		font-size: 11px;
	}
	input:not([type='checkbox']) {
		width: 180px;
	}
</style>
