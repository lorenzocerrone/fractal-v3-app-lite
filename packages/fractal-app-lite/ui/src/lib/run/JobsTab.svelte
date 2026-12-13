<script>
	// The jobs of the run on the page. A job opens its log; its node, the node in the
	// dataset.
	import { nodeKey } from '../stores/query.js';
	import { history } from '../stores/runs.svelte.js';
	import { selection, select } from '../stores/selection.svelte.js';
	import { flow } from '../stores/workflow.svelte.js';
	import { stepColourOf } from '../ui/index.js';
	import { TONE, seconds, where } from './words.js';
	import { STATES, RUNS, RUN_VIEW } from '../words.js';

	let onlyFailed = $state(false);
	const run = $derived(history.run);
	const all = $derived(run?.jobs || []);
	const failed = $derived(all.filter((job) => job.state === 'failed').length);
	const jobs = $derived(all.filter((job) => !onlyFailed || job.state === 'failed'));
</script>

{#if run}
	<section class="jobs" data-testid="jobs">
		<div class="jobs-head">
			<h3>{RUNS.jobs}</h3>
			{#if failed}<span class="chip refuse" data-state="failed" data-count={failed}>{failed} {STATES.failed.word}</span>{/if}
			<span class="grow"></span>
			<label class="row small"><input type="checkbox" bind:checked={onlyFailed} />{RUNS.failedOnly}</label>
			<span class="muted small">{all.length}</span>
		</div>
		<div class="list">
			{#if all.length === 0}
				<div class="muted small">{RUN_VIEW.noJobs}</div>
			{:else}
				<table>
					<thead
						><tr><th>{RUNS.step}</th><th>{RUNS.node}</th><th>{RUNS.state}</th><th class="num">{RUNS.time}</th><th></th></tr></thead
					>
					<tbody>
						{#each jobs.slice(0, 400) as job (job.job)}
							<tr class:chosen={selection.job === job.job}>
								<td class="step" style:--step={stepColourOf(flow.draft, job.step)}
									><span class="square" aria-hidden="true"></span>{job.step}</td
								>
								<td
									><button
										class="link mono"
										title={RUN_VIEW.showNodeTitle}
										onclick={() => select({ node: nodeKey(job.primary) }, { link: true })}>{where(job.primary)}</button
									></td
								>
								<td><span class="state {TONE[job.state]}" data-state={job.state}>{job.state}</span></td>
								<td class="num">{seconds(job.started, job.ended)}</td>
								<td><button class="quiet" onclick={() => select({ run: run.run, job: job.job })}>{RUNS.log}</button></td>
							</tr>
							{#if job.error}
								<tr class="said"><td colspan="5"><pre class="error">{job.error.split('\n').at(-1)}</pre></td></tr>
							{/if}
						{/each}
					</tbody>
				</table>
				{#if jobs.length > 400}<div class="muted small">{RUN_VIEW.moreJobs(jobs.length - 400)}</div>{/if}
			{/if}
		</div>
	</section>
{:else}
	<div class="muted">{RUNS.noRunHint}</div>
{/if}

<style>
	.jobs {
		display: flex;
		flex-direction: column;
		min-width: 0;
		border: 1px solid var(--line);
		border-radius: var(--radius);
		background: var(--card);
	}
	.jobs-head {
		display: flex;
		align-items: center;
		gap: 10px;
		height: 36px;
		padding: 0 14px;
		border-bottom: 1px solid var(--line);
	}
	.jobs-head h3 {
		font-weight: var(--weight-title);
	}
	/* A long list scrolls in its box: the log beside it, or under it, stays near. */
	.list {
		max-height: 460px;
		padding: 4px 14px 12px;
		overflow: auto;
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
		white-space: nowrap;
	}
	.said td {
		height: auto;
		border-top: none;
		padding-top: 0;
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
	.chosen td {
		background: var(--centre);
	}
	/* The state of a job, a word in the colour of its state; blue is never a text. */
	.state {
		font-weight: var(--weight-bold);
		color: var(--muted);
	}
	.state.ok {
		color: var(--state-exists);
	}
	.state.refuse {
		color: var(--state-failed);
	}
	.state.warn {
		color: var(--state-blocked);
	}
	.error {
		margin: 0;
		color: var(--refuse);
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}
	.link {
		border: none;
		background: none;
		padding: 0;
		color: inherit;
		cursor: pointer;
		text-align: left;
	}
	.link:hover {
		text-decoration: underline;
		text-decoration-color: var(--underline);
	}
</style>
