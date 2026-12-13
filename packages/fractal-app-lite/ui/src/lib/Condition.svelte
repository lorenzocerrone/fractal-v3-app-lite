<script>
	// One condition of a `where`, and the conditions inside it: `all of`, `any of`,
	// `not`, a predicate on an attribute (`=`, `in`, `exists`) and a named filter.
	// A condition that the form cannot show (`has_derived`) is edited as JSON, and
	// each condition can be: the button {} shows its JSON.
	import { ACTIONS, CONDITION } from './words.js';
	import Condition from './Condition.svelte';
	import { data } from './stores/data.svelte.js';
	import { flow } from './stores/workflow.svelte.js';

	// `onchange(next)` with the new condition, or with null to remove it.
	let { value, onchange, filters = true } = $props();

	let asJson = $state(false);
	let text = $state('');
	let bad = $state(false);
	const list = `values-${Math.random().toString(36).slice(2)}`;

	const kind = $derived.by(() => {
		if (value === null || typeof value !== 'object' || Array.isArray(value)) return 'json';
		if (Array.isArray(value.all)) return 'all';
		if (Array.isArray(value.any)) return 'any';
		if ('not' in value) return 'not';
		if (typeof value.filter === 'string') return 'filter';
		if ((value.type === 'exists' || value.type === 'equals') && typeof value.attribute === 'string') {
			return 'attribute';
		}
		return 'json';
	});
	const operator = $derived(
		value?.type === 'exists' ? 'exists' : Array.isArray(value?.value) ? 'in' : '='
	);

	const attributes = $derived.by(() => {
		const keys = new Set();
		for (const node of data.nodes) {
			for (const key of Object.keys(node.fractal?.values || {})) keys.add(`values.${key}`);
		}
		return ['name', 'path', 'type', 'role', ...[...keys].sort()];
	});

	function valuesOf(attribute) {
		const seen = new Set();
		for (const node of data.nodes) {
			const found = attribute.startsWith('values.')
				? node.fractal?.values?.[attribute.slice(7)]
				: attribute === 'role'
					? node.fractal?.role
					: node[attribute];
			if (found !== undefined && found !== null) seen.add(String(found));
			if (seen.size > 300) break;
		}
		return [...seen].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
	}

	// A value as the node record holds it: a number stays a number.
	function typed(attribute, entered) {
		for (const node of data.nodes) {
			const found = attribute.startsWith('values.') ? node.fractal?.values?.[attribute.slice(7)] : undefined;
			if (found !== undefined && String(found) === entered) return found;
		}
		return entered;
	}

	const plain = () => $state.snapshot(value);

	function setOperator(wanted) {
		const { attribute } = value;
		if (wanted === 'exists') return onchange({ type: 'exists', attribute });
		const old = Array.isArray(value.value) ? value.value : value.value === undefined ? [] : [value.value];
		onchange({ type: 'equals', attribute, value: wanted === 'in' ? old : (old[0] ?? '') });
	}

	function child(key, index, next) {
		const children = [...plain()[key]];
		if (next === null) children.splice(index, 1);
		else children[index] = next;
		if (children.length === 0) onchange(null);
		else onchange({ [key]: children });
	}

	const LINE = { type: 'equals', attribute: 'name', value: '' };

	function openJson() {
		text = JSON.stringify(plain(), null, 1);
		bad = false;
		asJson = true;
	}

	function applyJson() {
		try {
			onchange(JSON.parse(text));
			asJson = false;
		} catch {
			bad = true;
		}
	}
</script>

<div class="condition {kind}">
	{#if asJson}
		<div class="row line">
			<textarea class="mono grow" class:bad rows="3" aria-label={CONDITION.asJson} bind:value={text}></textarea>
			<button class="quiet small" onclick={applyJson}>{ACTIONS.apply}</button>
			<button class="quiet small" onclick={() => (asJson = false)}>{ACTIONS.cancel}</button>
		</div>
	{:else if kind === 'json'}
		<div class="row line">
			<code class="mono small grow json">{JSON.stringify(value)}</code>
			<button class="quiet small" onclick={openJson} title={CONDITION.asJson}>{ACTIONS.edit}</button>
			<button class="quiet" onclick={() => onchange(null)} title={CONDITION.removeCondition} aria-label={CONDITION.removeCondition}>×</button>
		</div>
	{:else if kind === 'all' || kind === 'any'}
		<div class="row line">
			<select
				aria-label="all or any"
				value={kind}
				onchange={(event) => onchange({ [event.target.value]: plain()[kind] })}
			>
				<option value="all">{CONDITION.all}</option>
				<option value="any">{CONDITION.any}</option>
			</select>
			<span class="grow"></span>
			<button class="quiet small" onclick={openJson} title={CONDITION.asJson}>{'{}'}</button>
			<button class="quiet" onclick={() => onchange(null)} title={CONDITION.removeGroup} aria-label={CONDITION.removeGroup}>×</button>
		</div>
		<div class="children">
			{#each value[kind] as one, index}
				<Condition value={one} {filters} onchange={(next) => child(kind, index, next)} />
			{/each}
			<div class="row">
				<button class="quiet small" onclick={() => onchange({ [kind]: [...plain()[kind], LINE] })}>+ line</button>
				<button
					class="quiet small"
					onclick={() => onchange({ [kind]: [...plain()[kind], { [kind === 'all' ? 'any' : 'all']: [LINE] }] })}
					>+ {kind === 'all' ? 'any of' : 'all of'}</button
				>
			</div>
		</div>
	{:else if kind === 'not'}
		<div class="row line">
			<span class="chip warn">{CONDITION.not}</span>
			<span class="grow"></span>
			<button class="quiet small" onclick={() => onchange(plain().not)} title={CONDITION.removeNotTitle}>{CONDITION.removeNot}</button>
			<button class="quiet" onclick={() => onchange(null)} title={CONDITION.removeCondition} aria-label={CONDITION.removeCondition}>×</button>
		</div>
		<div class="children">
			<Condition value={value.not} {filters} onchange={(next) => onchange(next === null ? null : { not: next })} />
		</div>
	{:else if kind === 'filter'}
		<div class="row line">
			<span class="muted small">{CONDITION.filter}</span>
			<select aria-label="filter" value={value.filter} onchange={(event) => onchange({ filter: event.target.value })}>
				{#each Object.keys(flow.draft.filters || {}).includes(value.filter) ? Object.keys(flow.draft.filters || {}) : [value.filter, ...Object.keys(flow.draft.filters || {})] as name}
					<option>{name}</option>
				{/each}
			</select>
			<span class="grow"></span>
			<button class="quiet small" onclick={() => onchange({ not: plain() })} title={CONDITION.negate}>{CONDITION.not}</button>
			<button class="quiet" onclick={() => onchange(null)} title={CONDITION.removeCondition} aria-label={CONDITION.removeCondition}>×</button>
		</div>
	{:else}
		<div class="row line">
			<select
				aria-label="attribute"
				value={value.attribute}
				onchange={(event) => onchange({ ...plain(), attribute: event.target.value })}
			>
				{#each attributes.includes(value.attribute) ? attributes : [value.attribute, ...attributes] as name}
					<option>{name}</option>
				{/each}
			</select>
			<select aria-label="operator" value={operator} onchange={(event) => setOperator(event.target.value)}>
				<option>=</option><option>in</option><option>exists</option>
			</select>
			{#if operator === '='}
				<input
					class="value"
					aria-label="value"
					list={list}
					value={value.value}
					onchange={(event) => onchange({ ...plain(), value: typed(value.attribute, event.target.value) })}
				/>
			{:else if operator === 'in'}
				<input
					class="value wide"
					aria-label="values"
					list={list}
					value={value.value.join(', ')}
					placeholder="a, b, c"
					onchange={(event) =>
						onchange({
							...plain(),
							value: event.target.value
								.split(',')
								.map((one) => one.trim())
								.filter(Boolean)
								.map((one) => typed(value.attribute, one))
						})}
				/>
			{/if}
			<datalist id={list}>
				{#each valuesOf(value.attribute) as one}<option value={one}></option>{/each}
			</datalist>
			<span class="grow"></span>
			<button class="quiet small" onclick={() => onchange({ not: plain() })} title={CONDITION.negate}>{CONDITION.not}</button>
			<button class="quiet small" onclick={openJson} title={CONDITION.asJson}>{'{}'}</button>
			<button class="quiet" onclick={() => onchange(null)} title={CONDITION.removeCondition} aria-label={CONDITION.removeCondition}>×</button>
		</div>
	{/if}
</div>

<style>
	.condition {
		width: 100%;
	}
	.line {
		gap: 4px;
		flex-wrap: nowrap;
		width: 100%;
	}
	.children {
		display: flex;
		flex-direction: column;
		gap: 3px;
		margin-left: 10px;
		padding-left: 8px;
		border-left: 2px solid var(--line);
	}
	.all > .children,
	.any > .children {
		border-left-color: var(--accent-soft);
	}
	.value {
		width: 110px;
	}
	.value.wide {
		width: 200px;
	}
	.json {
		overflow-wrap: anywhere;
	}
	textarea.bad {
		border-color: var(--refuse);
	}
</style>
