<script>
	// The record of one run: its state, why it stopped, what it did for each step,
	// and the workflow that it used.
	import { look } from '../stores/lens.svelte.js';
	import { history, ended, failure } from '../stores/runs.svelte.js';
	import { select } from '../stores/selection.svelte.js';
	import { TONE, clock, seconds } from './words.js';
	import { STATES } from '../words.js';
	// The columns of the counts of the preview, after the ones of the jobs.
	const HELD = ['exists', 'queued', 'blocked', 'refused'];
	import RunWorkflowDiff from './RunWorkflowDiff.svelte';

	let { run } = $props();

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
</script>

<section class="detail" data-testid="run-detail">
	<div class="row">
		<h2>Run {run.number}</h2>
		<span class="chip {TONE[run.state]}" data-testid="run-state">{run.state}</span>
		{#if failure(run)}<span class="chip refuse">{failure(run)}</span>{/if}
		<span class="muted small">{clock(run.started)} {seconds(run.started, run.ended)}</span>
		<span class="grow"></span>
		{#if run.deleted}<span class="chip">{run.deleted} nodes deleted</span>{/if}
		<button class="quiet" title="mark the nodes of this run in the dataset" onclick={() => look('run')}>its nodes</button>
		<button class="quiet" disabled={!older} title="the run before" onclick={() => select({ run: older.run, job: null })}
			>‹</button
		>
		<button class="quiet" disabled={!newer} title="the run after" onclick={() => select({ run: newer.run, job: null })}
			>›</button
		>
	</div>
	{#if run.error}
		<div class="notice small" data-testid="run-error">
			<b>{failure(run)}.</b>
			{#if run.error_kind === 'framework'}A system task or the runner failed: no job of the run is to blame, and a
				new run goes on from here.{:else}The application failed or stopped during the run.{/if}
			<pre class="error">{run.error}</pre>
		</div>
	{:else if run.state === 'stopped'}
		<div class="muted small">Stopped by the user. The next run applies the jobs that ended, and goes on.</div>
	{/if}
	<table>
		<thead>
			<tr
				><th>step</th><th class="num" data-state="running" title="jobs that run or wait for a place to run"
					>{STATES.running.word}</th
				><th class="num">done</th><th class="num" data-state="failed" title={STATES.failed.title}>{STATES.failed.word}</th
				><th class="num" title="changesets that the apply refused">refused cs.</th
				>{#each HELD as state}<th class="num" data-state={state} title={STATES[state].title}>{STATES[state].word}</th>{/each}<th
					data-state="current"
					title={STATES.current.title}>{STATES.current.label}</th
				></tr
			>
		</thead>
		<tbody>
			{#each run.counts as step}
				<tr>
					<td>{step.step}</td>
					<td class="num live">{running[step.step] || ''}</td>
					<td class="num">{step.done || ''}</td>
					<td class="num bad">{step.failed || ''}</td>
					<td class="num bad">{step.refused_changesets || ''}</td>
					<td class="num">{step.exist || ''}</td>
					<td class="num">{step.waiting || ''}</td>
					<td class="num">{step.blocked || ''}</td>
					<td class="num">{step.refused || ''}</td>
					<td>{step.closed ? 'yes' : ''}</td>
				</tr>
			{/each}
		</tbody>
	</table>
	{#if run.state === 'incomplete'}
		<div class="muted small">A second run of the same workflow can change the dataset: it creates the failed jobs again.</div>
	{/if}
	<RunWorkflowDiff {run} />
</section>

<style>
	.detail {
		display: flex;
		flex-direction: column;
		gap: 8px;
		min-width: 0;
	}
	.error {
		color: var(--refuse);
	}
	.bad {
		color: var(--refuse);
	}
	.live {
		color: var(--accent);
	}
</style>
