<script>
	// The status line of the runs, at the bottom of the workspace, always on the page:
	// the run that goes on, or the last one, with its state, its jobs that ended of
	// all of them and its failed jobs. It opens the run in the centre, and is selected
	// while the centre shows it. At the right, the last run that ended while another
	// goes on, and the history. `data-kind` says what the next run does, as the Run
	// button: a test reads it.
	import { history } from '../stores/runs.svelte.js';
	import { inCentre, openRun, select } from '../stores/selection.svelte.js';
	import { flow } from '../stores/workflow.svelte.js';
	import { planTotals } from './runButton.js';
	import { stepProgress } from './progress.js';
	import { RUNS, RUN_VIEW, STATES, runStateOf, runStateLabel } from '../words.js';

	const plan = $derived(
		!flow.preview
			? 'loading'
			: flow.preview.error
				? 'invalid'
				: (flow.preview?.check || []).length
					? 'refused'
					: planTotals(flow.preview)?.nothing
						? 'nothing'
						: 'ready'
	);

	// The run of the line: the one that goes on, or the last one. Its job records,
	// when the page holds them, say the jobs that run.
	const active = $derived(history.runs.find((one) => one.state === 'active') ?? null);
	const run = $derived(active ?? history.runs[0] ?? null);
	const counts = $derived.by(() => {
		if (!run) return null;
		const jobs = history.run?.run === run.run ? (history.run.jobs ?? null) : null;
		const steps = Object.values(stepProgress(run, jobs));
		const sum = (key) => steps.reduce((total, step) => total + step[key], 0);
		return { ended: sum('done') + sum('failed'), total: sum('total'), failed: sum('failed') };
	});
	// The last run that ended, while another goes on.
	const last = $derived(active ? (history.runs.find((one) => one.state !== 'active') ?? null) : null);

	const centre = $derived(inCentre());
	const runInCentre = $derived(centre.kind === 'run' && Boolean(run) && history.run?.run === run.run);
	const historyInCentre = $derived(centre.kind === 'history');
</script>

<section class="status" aria-label={RUN_VIEW.status} data-testid="run-status" data-kind={plan}>
	<b class="title">{RUNS.title}</b>
	{#if run}
		<button
			class="run"
			class:in-centre={runInCentre}
			aria-current={runInCentre ? 'true' : undefined}
			title={RUN_VIEW.showRun}
			data-testid="status-run"
			data-run={run.run}
			data-state={runStateOf(run)}
			data-done={counts.ended}
			data-total={counts.total}
			data-failed={counts.failed}
			onclick={() => openRun(run.run, { link: true })}
		>
			<span>{RUNS.run(run.number)}</span>
			<span aria-hidden="true">·</span>
			<b class="state {runStateOf(run)}" title={run.error || null}>{runStateLabel(run)}</b>
			{#if counts.total}
				<span aria-hidden="true">·</span>
				<span title={RUN_VIEW.ofTitle}>{RUN_VIEW.of(counts.ended, counts.total)}</span>
			{/if}
			{#if counts.failed}
				<span aria-hidden="true">·</span>
				<span class="failed">{counts.failed} {STATES.failed.word}</span>
			{/if}
		</button>
	{:else}
		<span class="muted">{RUNS.noRun}</span>
	{/if}
	<span class="grow"></span>
	{#if last}
		<button class="link" title={RUN_VIEW.lastRunTitle} data-testid="status-last" onclick={() => openRun(last.run, { link: true })}
			>{RUNS.run(last.number)}</button
		>
	{/if}
	<button
		class="link"
		class:in-centre={historyInCentre}
		aria-current={historyInCentre ? 'true' : undefined}
		title={RUN_VIEW.historyTitle}
		data-testid="status-history"
		data-count={history.runs.length}
		onclick={() => select({ show: 'history' }, { link: true })}>{RUNS.history}</button
	>
</section>

<style>
	.status {
		display: flex;
		align-items: center;
		gap: 14px;
		height: 32px;
		padding: 0 16px;
		background: var(--card);
		border-top: 1px solid var(--line);
		font-size: var(--text-sm);
		white-space: nowrap;
		overflow: hidden;
	}
	/* In a narrow window the run gives way, and the links at the right stay. */
	.status > :global(*) {
		flex: none;
	}
	.status > .run {
		flex: 0 1 auto;
		overflow: hidden;
	}
	.status > .run > :global(*) {
		flex: none;
	}
	.grow {
		flex: 1 1 0;
		min-width: 0;
	}
	.title {
		font-weight: var(--weight-title);
	}
	/* The run of the line: words on the line, with the dark border while the centre
	   shows it. */
	.run {
		display: flex;
		align-items: center;
		gap: 5px;
		min-width: 0;
		height: 24px;
		padding: 0 8px;
		border: 1.5px solid transparent;
		border-radius: var(--radius-sm);
		background: none;
		color: var(--muted);
		font-size: inherit;
	}
	.run:hover:not(.in-centre) {
		border-color: var(--edge);
	}
	.run.in-centre {
		border-color: var(--ink);
	}
	.state {
		color: var(--ink);
		font-weight: var(--weight-bold);
	}
	.state.complete {
		color: var(--state-exists);
	}
	.state.incomplete {
		color: var(--state-blocked);
	}
	.state.stopped,
	.state.failed,
	.failed {
		color: var(--state-failed);
	}
	.failed {
		font-weight: var(--weight-bold);
	}
	/* The links of the line: dark, bold, a thin grey underline. */
	.link {
		border: none;
		background: none;
		padding: 0;
		color: var(--ink);
		font-size: inherit;
		font-weight: var(--weight-bold);
		text-decoration: underline;
		text-decoration-color: var(--underline);
		text-decoration-thickness: 1px;
		text-underline-offset: 3px;
	}
	.link:hover,
	.link.in-centre {
		text-decoration-color: var(--ink);
	}
</style>
