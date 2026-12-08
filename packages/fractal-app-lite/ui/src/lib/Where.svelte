<script>
	// The condition of a selection: lines that must all hold. A line is `exists`, `=`
	// or `in` on one attribute, with or without `not`. Another condition stays as JSON.
	import { data } from './stores/data.svelte.js';
	import { flow, edited } from './stores/workflow.svelte.js';

	let { holder } = $props(); // the object that has the key `where`

	const lines = $derived(
		holder.where === undefined ? [] : Array.isArray(holder.where) ? holder.where : [holder.where]
	);

	const inner = (line) => (line.not && !Array.isArray(line.not) ? line.not : line);
	const simple = (line) => {
		const one = inner(line);
		return (one.type === 'exists' || one.type === 'equals') && typeof one.attribute === 'string';
	};
	const operator = (line) => {
		const one = inner(line);
		if (one.type === 'exists') return 'exists';
		return Array.isArray(one.value) ? 'in' : '=';
	};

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
			const value = attribute.startsWith('values.')
				? node.fractal?.values?.[attribute.slice(7)]
				: attribute === 'role'
					? node.fractal?.role
					: node[attribute];
			if (value !== undefined && value !== null) seen.add(String(value));
			if (seen.size > 300) break;
		}
		return [...seen].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
	}

	function write(next) {
		if (next.length === 0) delete holder.where;
		else holder.where = next;
		edited();
	}

	function change(index, update) {
		const next = lines.map((line) => $state.snapshot(line));
		const negated = Boolean(next[index].not);
		let one = { ...inner(next[index]), ...update };
		if (update.operator) {
			const { operator: wanted, ...rest } = one;
			one = rest;
			if (wanted === 'exists') one = { type: 'exists', attribute: one.attribute };
			else {
				const value = Array.isArray(one.value) ? one.value : one.value === undefined ? [] : [one.value];
				one = {
					type: 'equals',
					attribute: one.attribute,
					value: wanted === 'in' ? value : (value[0] ?? '')
				};
			}
		}
		const wantNot = update.negated === undefined ? negated : update.negated;
		delete one.negated;
		next[index] = wantNot ? { not: one } : one;
		write(next);
	}

	// A value as the node record holds it: a number stays a number.
	function typed(attribute, text) {
		for (const node of data.nodes) {
			const value = attribute.startsWith('values.')
				? node.fractal?.values?.[attribute.slice(7)]
				: undefined;
			if (value !== undefined && String(value) === text) return value;
		}
		return text;
	}

	const add = () => write([...lines.map((line) => $state.snapshot(line)), { type: 'equals', attribute: 'name', value: '' }]);
	const remove = (index) => write(lines.filter((_, at) => at !== index).map((line) => $state.snapshot(line)));

	function raw(index, text) {
		try {
			const next = lines.map((line) => $state.snapshot(line));
			next[index] = JSON.parse(text);
			write(next);
		} catch {
			// Not JSON yet: the line stays as it is.
		}
	}
</script>

<div class="where">
	{#each lines as line, index}
		<div class="row line">
			{#if simple(line)}
				{@const one = inner(line)}
				<label class="row small muted"
					><input
						type="checkbox"
						checked={Boolean(line.not)}
						onchange={(event) => change(index, { negated: event.target.checked })}
					/>not</label
				>
				<select
					value={one.attribute}
					onchange={(event) => change(index, { attribute: event.target.value })}
				>
					{#each attributes.includes(one.attribute) ? attributes : [one.attribute, ...attributes] as name}
						<option>{name}</option>
					{/each}
				</select>
				<select
					value={operator(line)}
					onchange={(event) => change(index, { operator: event.target.value })}
				>
					<option>=</option><option>in</option><option>exists</option>
				</select>
				{#if operator(line) === '='}
					<input
						class="value"
						list="values-{index}"
						value={one.value}
						onchange={(event) =>
							change(index, { value: typed(one.attribute, event.target.value) })}
					/>
				{:else if operator(line) === 'in'}
					<input
						class="value wide"
						list="values-{index}"
						value={one.value.join(', ')}
						placeholder="a, b, c"
						onchange={(event) =>
							change(index, {
								value: event.target.value
									.split(',')
									.map((text) => text.trim())
									.filter(Boolean)
									.map((text) => typed(one.attribute, text))
							})}
					/>
				{/if}
				<datalist id="values-{index}">
					{#each valuesOf(one.attribute) as value}<option {value}></option>{/each}
				</datalist>
			{:else if line.filter}
				<span class="chip offer">filter {line.filter}</span>
			{:else}
				<input
					class="mono grow"
					value={JSON.stringify(line)}
					onchange={(event) => raw(index, event.target.value)}
				/>
			{/if}
			<button class="quiet" onclick={() => remove(index)} title="remove the condition">×</button>
		</div>
	{/each}
	<button class="quiet small" onclick={add}>+ where</button>
	{#each Object.keys(flow.draft.filters || {}) as name}
		{#if !lines.some((line) => line.filter === name)}
			<button
				class="quiet small"
				onclick={() => write([...lines.map((line) => $state.snapshot(line)), { filter: name }])}
				>+ filter {name}</button
			>
		{/if}
	{/each}
</div>

<style>
	.where {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 3px;
	}
	.line {
		gap: 4px;
		flex-wrap: nowrap;
		width: 100%;
	}
	.value {
		width: 110px;
	}
	.value.wide {
		width: 200px;
	}
</style>
