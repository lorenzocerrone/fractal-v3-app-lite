<script>
	// The condition of a selection, of a relation or of a filter: lines that must all
	// hold. Each line is a condition, with groups inside (see Condition.svelte).
	import Condition from './Condition.svelte';
	import { flow, edited } from './stores/workflow.svelte.js';

	// `holder.where` is the condition. A filter names no filter: `filters` is false.
	let { holder, filters = true } = $props();

	const lines = $derived(
		holder.where === undefined ? [] : Array.isArray(holder.where) ? holder.where : [holder.where]
	);
	const plain = () => lines.map((line) => $state.snapshot(line));

	function write(next) {
		holder.where = next.length === 0 ? undefined : next.length === 1 ? next[0] : next;
		edited();
	}

	function change(index, next) {
		const all = plain();
		if (next === null) all.splice(index, 1);
		else all[index] = next;
		write(all);
	}

	const LINE = { type: 'equals', attribute: 'name', value: '' };
	const add = (one) => write([...plain(), one]);
</script>

<div class="where">
	{#each lines as line, index}
		<Condition value={line} {filters} onchange={(next) => change(index, next)} />
	{/each}
	<div class="row">
		<button class="quiet small" onclick={() => add(LINE)}>+ where</button>
		<button class="quiet small" onclick={() => add({ any: [LINE, LINE] })}>+ any of</button>
		{#if filters}
			{#each Object.keys(flow.draft.filters || {}) as name}
				{#if !lines.some((line) => line.filter === name)}
					<button class="quiet small" onclick={() => add({ filter: name })}>+ filter {name}</button>
				{/if}
			{/each}
		{/if}
	</div>
</div>

<style>
	.where {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 3px;
		width: 100%;
	}
</style>
