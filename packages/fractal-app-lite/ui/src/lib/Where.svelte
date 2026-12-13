<script>
	// The condition of a selection, of a relation or of a filter: lines that must all
	// hold. Each line is a condition, with groups inside (see Condition.svelte).
	import Condition from './Condition.svelte';
	import { flow, edited } from './stores/workflow.svelte.js';
	import { BINDING, STEP } from './words.js';

	// `holder.where` is the condition. A filter names no filter: `filters` is false.
	// `advanced`: the condition of a binding, behind "Advanced filter" while it has
	// no line.
	let { holder, filters = true, advanced = false } = $props();

	const lines = $derived(
		holder.where === undefined ? [] : Array.isArray(holder.where) ? holder.where : [holder.where]
	);
	const plain = () => lines.map((line) => $state.snapshot(line));
	let opened = $state(false);
	const shown = $derived(!advanced || opened || lines.length > 0);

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

{#if !shown}
	<button class="link small advanced" data-testid="advanced-filter" onclick={() => (opened = true)}
		>{BINDING.advancedFilter}</button
	>
{:else}
	<div class="where" class:boxed={advanced}>
		{#if advanced}
			<div class="row head">
				<span class="cap">Only the nodes where</span>
				<span class="grow"></span>
				{#if lines.length === 0}
					<button class="quiet" onclick={() => (opened = false)} title={STEP.closeFilter} aria-label={STEP.closeFilter}>×</button>
				{/if}
			</div>
		{/if}
		{#each lines as line, index}
			<Condition value={line} {filters} onchange={(next) => change(index, next)} />
		{/each}
		<div class="row">
			<button class="quiet small" onclick={() => add(LINE)}>+ condition</button>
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
{/if}

<style>
	.where {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 3px;
		width: 100%;
	}
	.where.boxed {
		border-left: 2px solid var(--line);
		padding-left: 8px;
	}
	.head {
		width: 100%;
	}
	.advanced {
		align-self: flex-start;
	}
	.link {
		border: none;
		background: none;
		padding: 0;
		color: var(--ink);
		font-weight: var(--weight-bold);
		text-decoration: underline;
		text-decoration-color: color-mix(in srgb, var(--muted) 60%, var(--card));
		text-underline-offset: 3px;
		cursor: pointer;
	}
	.link:hover {
		text-decoration-color: var(--ink);
	}
</style>
