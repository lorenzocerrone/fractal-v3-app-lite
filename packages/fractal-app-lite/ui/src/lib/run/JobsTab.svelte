<script>
	// The jobs of the run on the page. A job opens its log; its node, the node in the
	// dataset. With "Failed only", the failed jobs are in groups by their error
	// message: a row with the message and the count, above its jobs.
	import { nodeKey } from '../stores/query.js';
	import { history } from '../stores/runs.svelte.js';
	import { selection, select } from '../stores/selection.svelte.js';
	import { flow } from '../stores/workflow.svelte.js';
	import { stepColourOf } from '../ui/index.js';
	import { TONE, seconds, where } from './words.js';
	import { failedGroups } from './groups.js';
	import { STATES, RUNS, RUN_VIEW, FAILURES } from '../words.js';

	// The table shows this many jobs at most.
	const most = 400;

	let onlyFailed = $state(false);
	const run = $derived(history.run);
	const all = $derived(run?.jobs || []);
	const failed = $derived(all.filter((job) => job.state === 'failed').length);
	const jobs = $derived(all.filter((job) => !onlyFailed || job.state === 'failed'));
	// The groups of the failed jobs, cut where the table holds `most` jobs.
	const groups = $derived.by(() => {
		if (!onlyFailed) return [];
		let room = most;
		const shown = [];
		for (const group of failedGroups(all)) {
			if (room <= 0) break;
			shown.push({ ...group, shown: group.jobs.slice(0, room) });
			room -= group.jobs.length;
		}
		return shown;
	});
</script>

{#snippet row(job, said)}
	<tr class:chosen={selection.job === job.job}>
		<td class="step" style:--step={stepColourOf(flow.draft, job.step)}><span class="square" aria-hidden="true"></span>{job.step}</td>
		<td
			><button class="link mono" title={RUN_VIEW.showNodeTitle} onclick={() => select({ node: nodeKey(job.primary) }, { link: true })}
				>{where(job.primary)}</button
			></td
		>
		<td><span class="state {TONE[job.state]}" data-state={job.state}>{job.state}</span></td>
		<td class="num">{seconds(job.started, job.ended)}</td>
		<td><button class="quiet" onclick={() => select({ run: run.run, job: job.job })}>{RUNS.log}</button></td>
	</tr>
	{#if said && job.error}
		<tr class="said"><td colspan="5"><pre class="error">{job.error.split('\n').at(-1)}</pre></td></tr>
	{/if}
{/snippet}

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
					{#if onlyFailed}
						{#each groups as group (group.message)}
							<tbody data-testid="failed-group" data-count={group.jobs.length}>
								<tr class="group">
									<th scope="rowgroup" colspan="5"
										><span class="message"
											>{#if group.message}<pre class="error">{group.message}</pre>{:else}<span class="muted">{FAILURES.noMessage}</span
												>{/if}</span
										><b class="count">{FAILURES.count(group.jobs.length)}</b></th
									>
								</tr>
								{#each group.shown as job (job.job)}{@render row(job, false)}{/each}
							</tbody>
						{/each}
					{:else}
						<tbody>
							{#each jobs.slice(0, most) as job (job.job)}{@render row(job, true)}{/each}
						</tbody>
					{/if}
				</table>
				{#if jobs.length > most}<div class="muted small">{RUN_VIEW.moreJobs(jobs.length - most)}</div>{/if}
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
	/* The row of a group: its message and its count, above its jobs. */
	/* A head of rows, in the style of a row of the table, not of its head. */
	.group th {
		height: auto;
		padding: 8px 8px 4px;
		vertical-align: middle;
		border-top: 1px solid var(--line);
		background: var(--band);
		color: var(--ink);
		font-size: inherit;
		font-weight: normal;
		letter-spacing: normal;
		text-align: left;
		text-transform: none;
		white-space: normal;
	}
	.group .message {
		display: inline;
	}
	.group .error {
		display: inline;
		font-weight: var(--weight-bold);
	}
	.group .count {
		margin-left: 10px;
		color: var(--state-failed);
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
	/* The state of a job, a word in the colour of its state; petrol is never a text. */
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
