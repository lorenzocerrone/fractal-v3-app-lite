<script module>
	// Whether the view is built: the centre shows it for `show=run`
	// (`centre/views.js`).
	export const filled = true;
</script>

<script>
	// A run in the centre (boards G and T4): its record with the strip of its counts,
	// the graph of the steps with the progress of the run, its jobs and the log of
	// one job side by side, and what it did for each step. A run that the person
	// starts in this page opens it (`openRun`); so do the status line, the history
	// and a link from a node. A card of the graph puts its step in the editor.
	import Dag from '../Dag.svelte';
	import RunDetail from '../run/RunDetail.svelte';
	import JobsTab from '../run/JobsTab.svelte';
	import LogTab from '../run/LogTab.svelte';
	import { followLastRun } from '../run/lastRun.svelte.js';
	import { stepProgress } from '../run/progress.js';
	import { history } from '../stores/runs.svelte.js';
	import { select } from '../stores/selection.svelte.js';
	import { flow } from '../stores/workflow.svelte.js';
	import { RUNS, RUN_VIEW } from '../words.js';

	// The run before, for what changed in the workflow since (`RunDetail`).
	$effect(() => followLastRun(history.runs, history.run));

	const run = $derived(history.run);
	// The progress of this run on the graph: done of total on a card, with the failed
	// jobs of each step. A run that ended says what it did, not what the next run does:
	// a step with no job in it says the nodes that existed.
	const progress = $derived.by(() => {
		if (!run) return { active: false, steps: {} };
		const steps = stepProgress(run, run.jobs ?? null);
		if (run.state === 'active') return { active: true, steps };
		for (const one of run.counts || []) if (steps[one.step]) steps[one.step].exist = one.exist || 0;
		return { active: false, ended: true, steps };
	});
</script>

<div class="view" data-testid="run-view" data-run={run?.run ?? null}>
	{#if run}
		<RunDetail {run}>
			{#snippet graph()}
				<section class="box canvas" aria-label={RUN_VIEW.graph} data-testid="run-graph">
					<Dag workflow={flow.draft} {progress} direction="right" onselect={(id) => select({ step: id })} />
				</section>
			{/snippet}
			<div class="two">
				<JobsTab />
				<LogTab />
			</div>
		</RunDetail>
	{:else}
		<div class="muted">{RUNS.noRunHint}</div>
	{/if}
</div>

<style>
	/* The view takes the height of the centre (`RunDetail`). */
	.view {
		flex: 1;
		display: flex;
		flex-direction: column;
		gap: 14px;
		min-width: 0;
		min-height: 0;
	}
	.box {
		border: 1px solid var(--line);
		border-radius: var(--radius);
		background: var(--card);
	}
	/* The graph on a grid of dots, in the middle; it scrolls in its window when it is
	   larger. Its floor holds the graph of a usual workflow, with its legend. */
	.canvas {
		flex: 1 1 auto;
		min-height: 280px;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 6px;
		padding: 20px 16px 8px;
		overflow: hidden;
		background: radial-gradient(circle at 1px 1px, var(--line) 1px, transparent 1.5px) 0 0 / 20px 20px, var(--card);
	}
	/* The jobs, and the log beside them; under them where the two do not fit. */
	.two {
		display: flex;
		flex-wrap: wrap;
		gap: 14px;
		align-items: flex-start;
	}
	.two > :global(*) {
		flex: 1 1 280px;
	}
	.two > :global(:first-child) {
		flex: 2 1 480px;
	}
</style>
