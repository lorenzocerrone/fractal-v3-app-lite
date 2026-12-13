<script>
	// The record of one run: its state, why it stopped, its counts in a strip of facts,
	// what it did for each step, and the workflow that it used. What the caller puts
	// inside goes under the strip: `graph` first, then the rest (the jobs and the
	// log). The record takes the height that it is given: the graph takes what is
	// left, and what is under the graph scrolls in its own box.
	import { data } from '../stores/data.svelte.js';
	import { look } from '../stores/lens.svelte.js';
	import { page } from '../stores/page.svelte.js';
	import { history, ended, failure } from '../stores/runs.svelte.js';
	import { select } from '../stores/selection.svelte.js';
	import { flow } from '../stores/workflow.svelte.js';
	import { stepColourOf } from '../ui/index.js';
	import { diff } from '../workflow/diff.js';
	import { lastRun } from './lastRun.svelte.js';
	import { stepProgress } from './progress.js';
	import { TONE, clock, seconds } from './words.js';
	import { STATES, RUNS, RUN_STATES, RUN_VIEW, WORKFLOW_VIEW } from '../words.js';
	import { EXPLORER_WINDOW, EXPLORER_FEATURES, explorerAddress, explorerResults, inWindow } from '../viewer/window.js';
	import RunWorkflowDiff from './RunWorkflowDiff.svelte';
	import LinkButton from './LinkButton.svelte';
	import { showChanges, runVersion } from '../versions/versions.js';

	let { run, graph = null, children = null } = $props();

	// The columns of the counts of the preview, after the ones of the jobs.
	const HELD = ['exists', 'queued', 'blocked', 'refused'];

	// The jobs that run now, by step: the counts of the run come from the server
	// as jobs end, and these from the job records as they change.
	const running = $derived(
		(run.jobs || []).reduce((count, job) => {
			if (!ended(job)) count[job.step] = (count[job.step] || 0) + 1;
			return count;
		}, {})
	);
	const older = $derived(history.runs.find((one) => one.number === run.number - 1));
	const newer = $derived(history.runs.find((one) => one.number === run.number + 1));

	// The strip of the counts: the jobs of the run by their state, as the graph has
	// them (`stepProgress`), and the jobs that the last plan of the run left blocked.
	const counts = $derived.by(() => {
		const steps = Object.values(stepProgress(run, run.jobs ?? null));
		const sum = (key) => steps.reduce((total, step) => total + step[key], 0);
		return {
			total: sum('total'),
			done: sum('done'),
			running: sum('running'),
			failed: sum('failed'),
			queued: sum('waiting'),
			blocked: (run.counts || []).reduce((total, step) => total + (step.blocked || 0), 0)
		};
	});
	const FACTS = [
		['done', RUNS.done, 'exists'],
		['running', STATES.running.label, 'running'],
		['failed', STATES.failed.label, 'failed'],
		['blocked', STATES.blocked.label, 'blocked'],
		['queued', STATES.queued.label, 'queued']
	];
	const part = (count) => (counts.total ? `${(100 * count) / counts.total}%` : '0');

	// What changed in the workflow since the run before, when the page holds both
	// copies: the run before is the last run that ended (`lastRun`).
	const since = $derived(
		lastRun.run?.workflow && run.workflow && lastRun.run.number === run.number - 1
			? diff(lastRun.run.workflow, run.workflow).length
			: null
	);

	// At the end of a run, its results in the explorer: the table that it made.
	const results = $derived(run.state === 'active' || !page.name ? null : explorerResults(data.nodes, run.run));
	const resultsAddress = $derived(results ? explorerAddress(page.name, results.path, results.table) : null);
</script>

<section class="detail" data-testid="run-detail">
	<div class="row head">
		<h2 class="text-title-xl">{RUNS.run(run.number)}</h2>
		<span class="chip {TONE[run.state]}" data-testid="run-state" data-state={run.state}>{RUN_STATES[run.state]?.label ?? run.state}</span>
		{#if failure(run)}<span class="chip refuse">{failure(run)}</span>{/if}
		<span class="muted">{clock(run.started)} {seconds(run.started, run.ended)}</span>
		<span class="grow"></span>
		{#if run.deleted}<span class="chip">{RUN_VIEW.deleted(run.deleted)}</span>{/if}
		{#if resultsAddress}
			<a
				class="button"
				href={resultsAddress}
				target={EXPLORER_WINDOW}
				data-testid="explore-results"
				data-table={results.table}
				title={RUNS.exploreResultsTitle}
				onclick={inWindow(resultsAddress, EXPLORER_WINDOW, EXPLORER_FEATURES)}>{RUNS.exploreResults} ↗&#xFE0E;</a
			>
		{/if}
		<button class="quiet" title={RUNS.theirNodesTitle} onclick={() => look('run')}>{RUNS.theirNodes}</button>
		{#if older}
			<button title={RUNS.before} aria-label="{RUNS.before} · {RUNS.run(older.number)}" onclick={() => select({ run: older.run, job: null })}
				>‹ {RUNS.run(older.number)}</button
			>
		{/if}
		{#if newer}
			<button title={RUNS.after} aria-label="{RUNS.after} · {RUNS.run(newer.number)}" onclick={() => select({ run: newer.run, job: null })}
				>{RUNS.run(newer.number)} ›</button
			>
		{/if}
		<button title={WORKFLOW_VIEW.open} data-testid="run-workflow-view" onclick={() => select({ show: 'workflow' }, { link: true })}
			>{RUN_VIEW.workflow}</button
		>
	</div>
	{#if run.error}
		<div class="notice small" data-testid="run-error">
			<b>{failure(run)}.</b>
			{run.error_kind === 'framework' ? RUN_VIEW.frameworkFailed : RUN_VIEW.applicationFailed}
			<pre class="error">{run.error}</pre>
		</div>
	{:else if run.state === 'stopped'}
		<div class="muted small">{RUN_VIEW.stopped}</div>
	{/if}

	<section class="facts" aria-label={RUN_VIEW.facts} data-testid="run-facts">
		<div class="fact first" data-fact="jobs">
			<span class="row">
				<span class="label" data-testid="run-total" data-count={counts.total}>{WORKFLOW_VIEW.jobs(counts.total)}</span>
				<span class="grow"></span>
				{#if since}<span class="since"><LinkButton title={RUN_VIEW.sinceTitle} data-testid="run-since" data-count={since} onclick={() => select(showChanges(runVersion(lastRun.run.run), runVersion(run.run)), { link: true })}
						>{RUN_VIEW.since(since, run.number - 1)}</LinkButton
					></span>{/if}
			</span>
			<span class="bar" aria-hidden="true">
				<span class="done" style:width={part(counts.done)}></span><span class="running" style:width={part(counts.running)}></span><span
					class="failed"
					style:width={part(counts.failed)}
				></span>
			</span>
		</div>
		{#each FACTS as [key, label, state] (key)}
			<div class="fact" data-fact={key}>
				<span class="value {state}" data-state={state} data-count={counts[key]}>{counts[key]}</span>
				<span class="label">{label}</span>
			</div>
		{/each}
	</section>

	{@render graph?.()}

	<div class="below" data-testid="run-below">
		{@render children?.()}

		<section class="box steps">
			<div class="box-head"><h3>{RUN_VIEW.steps}</h3></div>
			<div class="box-body">
				<table>
					<thead>
						<tr
							><th>{RUNS.step}</th><th class="num" data-state="running" title={RUNS.runningTitle}>{STATES.running.label}</th
							><th class="num" title={RUNS.doneTitle}>{RUNS.done}</th><th class="num" data-state="failed" title={STATES.failed.title}
								>{STATES.failed.label}</th
							><th class="num" title={RUNS.notAppliedTitle}>{RUNS.notApplied}</th
							>{#each HELD as state}<th class="num" data-state={state} title={STATES[state].title}>{STATES[state].label}</th
							>{/each}<th data-state="current" title={STATES.current.title}>{STATES.current.label}</th></tr
						>
					</thead>
					<tbody>
						{#each run.counts as step}
							<tr>
								<td class="step" style:--step={stepColourOf(flow.draft, step.step)}
									><span class="square" aria-hidden="true"></span>{step.step}</td
								>
								<td class="num live">{running[step.step] || ''}</td>
								<td class="num">{step.done || ''}</td>
								<td class="num bad">{step.failed || ''}</td>
								<td class="num bad">{step.refused_changesets || ''}</td>
								<td class="num">{step.exist || ''}</td>
								<td class="num">{step.waiting || ''}</td>
								<td class="num">{step.blocked || ''}</td>
								<td class="num">{step.refused || ''}</td>
								<td class="ok">{step.closed ? RUNS.upToDate : ''}</td>
							</tr>
						{/each}
					</tbody>
				</table>
				{#if run.state === 'incomplete'}
					<div class="muted small">{RUN_VIEW.incomplete}</div>
				{/if}
				<RunWorkflowDiff {run} />
			</div>
		</section>
	</div>
</section>

<style>
	.detail {
		flex: 1;
		display: flex;
		flex-direction: column;
		gap: 14px;
		min-width: 0;
		min-height: 0;
	}
	.detail > :not(.below) {
		flex: none;
	}
	.below {
		flex: 0 100 auto;
		min-height: 160px;
		display: flex;
		flex-direction: column;
		gap: 14px;
		overflow: auto;
	}
	.head {
		align-items: center;
		gap: 10px;
	}
	.head h2 {
		font-weight: var(--weight-title);
		letter-spacing: -0.02em;
	}
	/* The strip of the counts, as the strip of facts of the workflow: a label in small
	   capitals, and a value. The line between two is the strip under them. */
	.facts {
		display: flex;
		flex-wrap: wrap;
		gap: 1px;
		overflow: hidden;
		border: 1px solid var(--line);
		border-radius: var(--radius);
		background: var(--line);
	}
	.fact {
		flex: 1 1 90px;
		display: flex;
		flex-direction: column;
		gap: 2px;
		padding: 10px 14px;
		background: var(--card);
		font-variant-numeric: tabular-nums;
	}
	.fact.first {
		flex: 3 1 260px;
		justify-content: space-between;
		gap: 8px;
	}
	.label {
		font-size: var(--text-xs);
		font-weight: var(--weight-bold);
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: var(--muted);
	}
	.value {
		font-size: var(--text-xl);
		font-weight: var(--weight-title);
		line-height: 1.1;
	}
	.value.failed {
		color: var(--state-failed);
	}
	.value.blocked {
		color: var(--state-blocked);
	}
	.since {
		font-size: var(--text-sm);
		font-weight: var(--weight-bold);
		white-space: nowrap;
	}
	/* The jobs that ended well, that run and that failed, of all the jobs of the run. */
	.bar {
		display: flex;
		height: 4px;
		overflow: hidden;
		border-radius: 2px;
		background: var(--line);
	}
	.bar .done {
		background: var(--state-exists);
	}
	.bar .running {
		background: var(--state-running);
	}
	.bar .failed {
		background: var(--state-failed);
	}
	.box {
		border: 1px solid var(--line);
		border-radius: var(--radius);
		background: var(--card);
		min-width: 0;
	}
	.box-head {
		display: flex;
		align-items: center;
		height: 36px;
		padding: 0 14px;
		border-bottom: 1px solid var(--line);
	}
	.box-head h3 {
		font-weight: var(--weight-title);
	}
	.box-body {
		display: flex;
		flex-direction: column;
		gap: 8px;
		padding: 4px 14px 12px;
		overflow-x: auto;
	}
	/* The table of T1, as the plan of the next run. */
	th {
		height: 26px;
		padding: 0 8px;
		vertical-align: middle;
		font-size: var(--text-xs);
		font-weight: var(--weight-bold);
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: var(--muted);
		white-space: nowrap;
	}
	td {
		height: 32px;
		padding: 4px 8px;
		vertical-align: middle;
		border-bottom: none;
		border-top: 1px solid var(--line);
		font-variant-numeric: tabular-nums;
	}
	td.step {
		white-space: nowrap;
		font-weight: var(--weight-bold);
	}
	.square {
		display: inline-block;
		width: 9px;
		height: 9px;
		margin-right: 7px;
		border-radius: 2px;
		background: var(--step);
	}
	.error {
		color: var(--refuse);
	}
	.bad {
		color: var(--state-failed);
	}
	.ok {
		color: var(--state-exists);
	}
</style>
