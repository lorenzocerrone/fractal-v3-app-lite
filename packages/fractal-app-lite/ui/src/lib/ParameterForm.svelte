<script>
	// The parameters of a step or of a scan, from the JSON Schema of the task.
	import { edited } from './stores/workflow.svelte.js';

	// `readonly`: the form shows what the task takes, and changes nothing: each field
	// holds its default, and the description of each parameter is in view.
	// `idPrefix`: for a page with more than one form.
	let { schema, values, readable = [], readonly = false, idPrefix = '' } = $props();

	const properties = $derived(Object.entries(schema?.properties || {}));
	const required = $derived(new Set(schema?.required || []));
	const unknown = $derived(
		Object.keys(values).filter((name) => !(schema?.properties || {})[name])
	);
	const kind = (property) =>
		property.enum ? 'enum' : ['string', 'number', 'integer', 'boolean'].includes(property.type) ? property.type : 'json';

	// The limits of a number or of a text, as the schema gives them.
	const LIMITS = [
		['minimum', '≥'],
		['exclusiveMinimum', '>'],
		['maximum', '≤'],
		['exclusiveMaximum', '<'],
		['minLength', 'length ≥'],
		['maxLength', 'length ≤']
	];
	const limits = (property) =>
		LIMITS.filter(([key]) => typeof property[key] === 'number')
			.map(([key, sign]) => `${sign} ${property[key]}`)
			.join(' · ');
	// The limits as attributes, for a test: `data-exclusive-maximum="1"`.
	const limitKeys = (property) =>
		Object.fromEntries(
			LIMITS.filter(([key]) => typeof property[key] === 'number').map(([key]) => [
				`data-${key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`,
				property[key]
			])
		);

	function set(name, value) {
		if (readonly) return;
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
		<label for="{idPrefix}p-{name}" title={property.description || ''}
			>{name}{#if required.has(name)}<span class="star">*</span>{/if}</label
		>
		<div class="row">
			{#if kind(property) === 'boolean'}
				<input
					id="{idPrefix}p-{name}"
					disabled={readonly}
					type="checkbox"
					checked={values[name] ?? property.default ?? false}
					onchange={(event) => set(name, event.target.checked)}
				/>
			{:else if kind(property) === 'enum'}
				<!-- A select gives a text: the value is the option of the schema with that
				     text, so that an option that is a number stays a number. -->
				<select
					id="{idPrefix}p-{name}"
					disabled={readonly}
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
					id="{idPrefix}p-{name}"
					disabled={readonly}
					value={values[name] ?? ''}
					placeholder={property.default ?? ''}
					onchange={(event) => set(name, event.target.value)}
				/>
			{:else if kind(property) === 'json'}
				<input
					id="{idPrefix}p-{name}"
					disabled={readonly}
					class="mono"
					value={values[name] === undefined ? '' : JSON.stringify(values[name])}
					placeholder="JSON"
					onchange={(event) => setJson(name, event.target.value)}
				/>
			{:else}
				<input
					id="{idPrefix}p-{name}"
					disabled={readonly}
					type="number"
					step={kind(property) === 'integer' ? 1 : 'any'}
					value={values[name] ?? ''}
					placeholder={property.default ?? ''}
					onchange={(event) =>
						set(name, event.target.value === '' ? undefined : Number(event.target.value))}
				/>
			{/if}
			{#if property.default !== undefined && values[name] === undefined}
				<span class="muted small" data-testid="param-default" data-name={name} data-value={JSON.stringify(property.default)}
					>default {JSON.stringify(property.default)}</span
				>
			{:else if readonly && required.has(name)}
				<span class="muted small">required</span>
			{/if}
			{#if readonly}<span class="muted small" data-testid="param-limits" data-name={name} {...limitKeys(property)}
					>{limits(property)}</span
				>{/if}
		</div>
		{#if readonly && property.description}
			<span></span>
			<div class="muted small about">{property.description}</div>
		{/if}
	{/each}
	{#each unknown as name}
		<label for="{idPrefix}u-{name}" class="unknown">{name}</label>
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
	.about {
		margin: -2px 0 4px;
		max-width: 640px;
	}
	code {
		font-family: var(--mono);
		font-size: 11px;
	}
	input:not([type='checkbox']) {
		width: 180px;
	}
</style>
