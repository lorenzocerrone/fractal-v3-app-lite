<script>
	// One run: its record, and its jobs. A job opens its log.
	import { nodeKey } from '../stores/query.js';
	import { history } from '../stores/runs.svelte.js';
	import { selection, select } from '../stores/selection.svelte.js';
	import { TONE, seconds, where } from './words.js';
	import RunDetail from './RunDetail.svelte';
	import { STATES, RUNS } from '../words.js';

	let onlyFailed = $state(false);
	const run = $derived(history.run);
	const all = $derived(run?.jobs || []);
	const failed = $derived(all.filter((job) => job.state === 'failed').length);
	const jobs = $derived(all.filter((job) => !onlyFailed || job.state === 'failed'));
</script>

{#if run}
	<div class="run">
		<RunDetail {run} />
		<section class="jobs" data-testid="jobs">
			<div class="row">
				<h2>{RUNS.jobs}</h2>
				<span class="muted small">{all.length}</span>
				{#if failed}<span class="chip refuse" data-state="failed" data-count={failed}>{failed} {STATES.failed.word}</span>{/if}
				<span class="grow"></span>
				<label class="row small"><input type="checkbox" bind:checked={onlyFailed} />{RUNS.failedOnly}</label>
			</div>
			{#if all.length === 0}
				<div class="muted small">The run started no job.</div>
			{:else}
				<div class="list">
					<table>
						<thead
							><tr><th>{RUNS.step}</th><th>{RUNS.node}</th><th>{RUNS.state}</th><th class="num">{RUNS.time}</th><th></th></tr></thead
						>
						<tbody>
							{#each jobs.slice(0, 400) as job (job.job)}
								<tr class:chosen={selection.job === job.job}>
									<td>{job.step}</td>
									<td
										><button
											class="link mono"
											title="show the node in the dataset"
											onclick={() => select({ node: nodeKey(job.primary) }, { link: true })}>{where(job.primary)}</button
										></td
									>
									<td><span class="chip {TONE[job.state]}">{job.state}</span></td>
									<td class="num">{seconds(job.started, job.ended)}</td>
									<td><button class="quiet" onclick={() => select({ run: run.run, job: job.job })}>{RUNS.log}</button></td>
								</tr>
								{#if job.error}
									<tr><td colspan="5"><pre class="error">{job.error.split('\n').at(-1)}</pre></td></tr>
								{/if}
							{/each}
						</tbody>
					</table>
					{#if jobs.length > 400}<div class="muted small">… and {jobs.length - 400} more jobs.</div>{/if}
				</div>
			{/if}
		</section>
	</div>
{:else}
	<div class="muted">{RUNS.noRunHint}</div>
{/if}

<style>
	.run {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
		gap: 16px;
		align-items: start;
	}
	.jobs {
		display: flex;
		flex-direction: column;
		gap: 8px;
		min-width: 0;
	}
	.chosen td {
		background: var(--accent-soft);
	}
	.error {
		color: var(--refuse);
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
		color: var(--accent);
		text-decoration: underline;
	}
</style>
