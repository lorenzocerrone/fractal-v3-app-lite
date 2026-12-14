<script>
	// The legend under the graph (board T1): the states of a card, the lines, and
	// the shapes at their ends. During a run (`active`), the petrol says what runs,
	// with the jobs that ended of all of them (board T4). For a run that ended
	// (`ended`), no card runs: the first key goes. For a graph of the changes
	// (`changes`, with the count of the steps that it does not draw: board T8), the
	// marks take the place of the states.
	import { GRAPH_LOOK, CHANGES } from './words.js';

	let { active = false, ended = false, changes = null } = $props();
</script>

<div class="legend" role="group" aria-label={GRAPH_LOOK.legend} data-testid="dag-legend">
	{#if changes}
		<span class="key" data-key="marked"><span class="swatch marked" aria-hidden="true"></span>{CHANGES.legendMarked}</span>
		{#if changes.removed}
			<span class="key" data-key="removed" data-count={changes.removed}
				><span class="swatch removed" aria-hidden="true"></span>{CHANGES.legendRemoved(changes.removed)}</span
			>
		{/if}
		<span class="key" data-key="same"><span class="swatch" aria-hidden="true"></span>{CHANGES.marks.same}</span>
	{:else}
		{#if !ended}
			<span class="key" data-key={active ? 'running' : 'next'}
				><span class="next" aria-hidden="true"></span>{active ? GRAPH_LOOK.running : GRAPH_LOOK.runsNext}</span
			>
		{/if}
		<span class="key" data-key="exists"><span class="exists" aria-hidden="true"></span>{GRAPH_LOOK.exists}</span>
	{/if}
	{#each Object.entries(GRAPH_LOOK.kinds) as [kind, words]}
		<span class="key" data-key={kind}><span class="line {kind}" aria-hidden="true"></span>{words}</span>
	{/each}
	<span class="rule" aria-hidden="true"></span>
	{#each Object.entries(GRAPH_LOOK.types) as [type, words]}
		<span class="key" data-key={type}
			><span class="end" aria-hidden="true"><span class="line short"></span><span class="shape {type}"></span></span
			>{words}</span
		>
	{/each}
</div>

<style>
	.legend {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 4px 14px;
		padding: 8px 4px 2px;
		font-size: var(--text-sm);
		color: var(--muted);
	}
	.key {
		display: inline-flex;
		align-items: center;
		gap: 7px;
		white-space: nowrap;
	}
	.next {
		flex: none;
		width: 12px;
		height: 9px;
		box-sizing: border-box;
		border-radius: 2px;
		background: var(--accent-soft);
		border: 1.5px solid var(--accent);
	}
	/* The marks of the changes: changed and added the pale petrol, removed the grey of
	   the band, the same white. */
	.swatch {
		flex: none;
		width: 12px;
		height: 9px;
		box-sizing: border-box;
		border-radius: 2px;
		border: 1px solid var(--edge);
		background: var(--card);
	}
	.swatch.marked {
		background: var(--accent-soft);
	}
	.swatch.removed {
		background: var(--band);
	}
	.exists {
		flex: none;
		width: 7px;
		height: 7px;
		border-radius: 50%;
		background: var(--state-exists);
	}
	.line {
		width: 22px;
		border-top: 1.5px solid var(--muted);
	}
	.line.secondary {
		border-top-style: dashed;
	}
	.line.indirect {
		border-top-style: dotted;
	}
	.line.short {
		width: 14px;
	}
	.rule {
		width: 1px;
		height: 14px;
		background: var(--line);
	}
	.end {
		display: inline-flex;
		align-items: center;
	}
	.shape {
		width: 9px;
		height: 9px;
		box-sizing: border-box;
		background: var(--muted);
	}
	.shape.image {
		border-radius: 50%;
	}
	.shape.label {
		border-radius: 50%;
		border: 1.8px solid var(--muted);
		background: var(--card);
	}
	.shape.table {
		border-radius: 1px;
	}
</style>
