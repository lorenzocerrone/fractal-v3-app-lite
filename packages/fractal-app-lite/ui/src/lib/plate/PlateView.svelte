<script>
	// The plate view of the dataset: the grid of the wells of each plate, each well in
	// the colour of its state, through the same lens as the tree. A well with marked
	// nodes inside has a ring and their count. A click on a well opens it in the tree.
	// During a run the wells fill as their jobs end: the nodes of a job arrive, and the
	// marks of the next run leave them.
	//
	// `tree`: the tree of `workspace/rows.js`. `marks`: the marks of the lens. `jobs`:
	// the jobs of the run to show, or none. `chosen`: the key of the node of the
	// selection. `blame`: a failed job of the run is to blame (false when the
	// framework failed). `onopen(key)`: a well to open in the tree.
	import { StateChip, NodeIcon } from '../ui/index.js';
	import { DATASET, PLATE, STATES, counted } from '../words.js';
	import { platesOf, wellOf, wellStates, legendOf } from './plate.js';

	let { tree, marks, jobs = [], blame = true, chosen = null, onopen } = $props();

	const plates = $derived(platesOf(tree));
	const states = $derived(wellStates(tree, plates, { marks, jobs, blame }));
	const legend = $derived(legendOf(states));
	const here = $derived(chosen ? wellOf(tree, chosen) : null);

	// The words of a well, for its tooltip: its place, then what is in it.
	function titleOf(well, at) {
		const parts = [`${PLATE.well} ${well.row}${well.column}`];
		for (const [state, count] of Object.entries(at.jobs)) parts.push(counted(count, state));
		for (const [state, count] of Object.entries(at.counts)) parts.push(counted(count, state));
		const named = at.marked - Object.values(at.counts).reduce((sum, count) => sum + count, 0);
		if (named > 0) parts.push(`${named} ${PLATE.marked}`);
		if (!at.state) parts.push(PLATE.empty);
		else if (at.state === 'exists' && parts.length === 1) parts.push(STATES.exists.label);
		return `${parts.join(' · ')}\n${PLATE.open}`;
	}
</script>

<div class="plates" data-testid="plate-view">
	{#each plates as plate (plate.key)}
		{@const columns = plate.columns.length}
		<section class="plate" data-testid="plate" data-key={plate.key}>
			<h3 class="name"><NodeIcon type="plate" ghost={plate.node.ghost} />{plate.node.name}</h3>
			<div class="grid" aria-label={plate.node.name} style:--columns={columns}>
				<div class="corner"></div>
				{#each plate.columns as column}<div class="head">{column}</div>{/each}
				{#each plate.rows as row}
					<div class="head side">{row}</div>
					{#each plate.columns as column}
						{@const well = plate.wells.get(`${row}|${column}`)}
						{#if well}
							{@const at = states.get(well.key)}
							<button
								class="well"
								class:marked={at.marked > 0}
								class:chosen={here === well.key}
								class:ghost={well.node.ghost}
								data-testid="plate-well"
								data-key={well.key}
								data-well="{row}/{column}"
								data-state={at.state}
								data-count={at.marked}
								aria-label="{PLATE.well} {row}{column}"
								aria-pressed={here === well.key}
								title={titleOf(well, at)}
								onclick={() => onopen?.(well.key)}
								>{#if at.marked}<span class="count">{at.marked}</span>{/if}</button
							>
						{:else}
							<div class="well none" aria-hidden="true"></div>
						{/if}
					{/each}
				{/each}
			</div>
		</section>
	{:else}
		<p class="empty">{DATASET.noPlate}</p>
	{/each}
	{#if legend.length}
		<div class="legend" aria-label={PLATE.legend} data-testid="plate-legend">
			{#each legend as { state, count }}
				<StateChip {state} {count} title={STATES[state].title} data-testid="plate-legend-state" data-count={count}
					>{STATES[state].label}</StateChip
				>
			{/each}
		</div>
	{/if}
</div>

<style>
	.plates {
		display: flex;
		flex-direction: column;
		gap: 14px;
		padding: 6px 12px 12px;
	}
	.name {
		display: flex;
		align-items: center;
		gap: 6px;
		margin: 0 0 6px;
		font-size: var(--text-md);
		font-weight: var(--weight-bold);
		font-family: var(--mono);
	}
	/* The grid keeps to the width of the pane: the wells are round, as large as the
	   width gives them, and no larger than a finger needs. */
	.grid {
		display: grid;
		grid-template-columns: 16px repeat(var(--columns), minmax(0, 34px));
		gap: 3px;
		align-items: center;
	}
	.head {
		text-align: center;
		font-size: var(--text-xs);
		color: var(--muted);
		font-variant-numeric: tabular-nums;
	}
	.head.side {
		text-align: left;
	}
	.well {
		--strong: var(--line);
		--soft: var(--card);
		aspect-ratio: 1;
		width: 100%;
		min-width: 0;
		padding: 0;
		border-radius: 50%;
		border: 1.5px solid var(--strong);
		background: var(--soft);
		display: flex;
		align-items: center;
		justify-content: center;
		font-size: var(--text-xs);
		font-weight: var(--weight-bold);
		font-variant-numeric: tabular-nums;
		color: var(--strong);
		cursor: pointer;
		transition:
			background-color 0.2s,
			border-color 0.2s;
	}
	.well.none {
		border-style: dotted;
		background: none;
		cursor: default;
	}
	.well.ghost {
		border-style: dashed;
	}
	.well:hover {
		filter: brightness(0.96);
	}
	.well.marked {
		box-shadow: 0 0 0 2px var(--accent-soft);
	}
	/* Selected: the dark border, never petrol (petrol is what runs next). */
	.well.chosen {
		outline: 2px solid var(--ink);
		outline-offset: 1px;
	}
	.count {
		line-height: 1;
	}
	.well[data-state='exists'] {
		--strong: var(--state-exists);
		--soft: var(--state-exists-soft);
	}
	.well[data-state='new'] {
		--strong: var(--state-new);
		--soft: var(--state-new-soft);
		border-style: dashed;
	}
	.well[data-state='rerun'] {
		--strong: var(--state-rerun);
		--soft: var(--state-rerun-soft);
	}
	.well[data-state='queued'] {
		--strong: var(--state-queued);
		--soft: var(--state-queued-soft);
		border-style: dashed;
	}
	.well[data-state='running'] {
		--strong: var(--state-running);
		--soft: var(--state-running-soft);
	}
	/* Petrol is a fill and a line, never a text: the count of a petrol well is dark. */
	.well[data-state='new'],
	.well[data-state='rerun'],
	.well[data-state='running'] {
		color: var(--ink);
	}
	.well[data-state='blocked'] {
		--strong: var(--state-blocked);
		--soft: var(--state-blocked-soft);
	}
	.well[data-state='failed'] {
		--strong: var(--state-failed);
		--soft: var(--state-failed-soft);
	}
	.well[data-state='deleted'] {
		--strong: var(--state-deleted);
		--soft: var(--state-deleted-soft);
	}
	/* A well with data and nothing marked is full; a well of the next run is not. */
	.well[data-state='exists']:not(.marked) {
		background: var(--state-exists);
		border-color: var(--state-exists);
	}
	.legend {
		display: flex;
		flex-wrap: wrap;
		gap: 4px 6px;
	}
	.empty {
		margin: 0;
		padding: 14px 4px;
		text-align: center;
		color: var(--muted);
		font-size: var(--text-sm);
	}
</style>
