<script>
	// Every run of the project, the newest first, and the probes of its scans.
	import { data } from '../stores/data.svelte.js';
	import { page, fail } from '../stores/page.svelte.js';
	import { history, moreRuns, failure } from '../stores/runs.svelte.js';
	import { select } from '../stores/selection.svelte.js';
	import { TONE, clock, seconds } from './words.js';

	const day = (text) => (text ? new Date(text).toLocaleDateString() : '');
	const total = (run, key) => run.counts.reduce((sum, step) => sum + (step[key] || 0), 0);
</script>

<div class="history">
	<div class="column">
		{#if history.runs.length === 0}
			<div class="muted">No run yet. The button on the bar starts one.</div>
		{:else}
			<table data-testid="runs">
				<thead
					><tr
						><th>#</th><th>state</th><th>started</th><th class="num">time</th><th class="num">deleted</th><th class="num"
							>done</th
						><th class="num">failed</th></tr
					></thead
				>
				<tbody>
					{#each history.runs as one (one.run)}
						<tr
							class="pick"
							class:chosen={history.run?.run === one.run}
							title="show the jobs of the run"
							onclick={() => select({ run: one.run, job: null })}
						>
							<td>{one.number}</td>
							<td
								><span class="chip {one.error ? 'refuse' : TONE[one.state]}" title={one.error || ''}
									>{one.error ? failure(one).toLowerCase() : one.state}</span
								></td
							>
							<td>{day(one.started)} {clock(one.started)}</td>
							<td class="num">{seconds(one.started, one.ended)}</td>
							<td class="num">{one.deleted || ''}</td>
							<td class="num">{total(one, 'done') || ''}</td>
							<td class="num">{total(one, 'failed') || ''}</td>
						</tr>
					{/each}
				</tbody>
			</table>
			{#if history.more}
				<div><button class="quiet" onclick={() => moreRuns(page.name).catch(fail)}>load more runs</button></div>
			{/if}
		{/if}
	</div>

	<div class="column">
		<div class="cap">probes of the scans</div>
		{#if data.probes.length === 0}
			<div class="muted small">No scan has probed.</div>
		{:else}
			<table data-testid="probes">
				<thead
					><tr
						><th>scan</th><th>state</th><th>ended</th><th class="num">new</th><th class="num">changed</th><th class="num"
							>same</th
						><th class="num">not seen</th></tr
					></thead
				>
				<tbody>
					{#each data.probes.slice(0, 12) as probe}
						<tr class="pick" title="show the scan in the editor" onclick={() => select({ step: probe.scan.id }, { link: true })}>
							<td>{probe.scan.id}</td>
							<td><span class="chip {TONE[probe.state]}" title={probe.error || ''}>{probe.state}</span></td>
							<td>{clock(probe.ended)}</td>
							<td class="num">{probe.result?.new.length ?? ''}</td>
							<td class="num">{probe.result?.changed.length ?? ''}</td>
							<td class="num">{probe.result?.same ?? ''}</td>
							<td class="num">{probe.result?.not_seen.length ?? ''}</td>
						</tr>
						{#if probe.error}
							<tr><td colspan="7"><pre class="error">{probe.error}</pre></td></tr>
						{/if}
					{/each}
				</tbody>
			</table>
		{/if}
	</div>
</div>

<style>
	.history {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
		gap: 16px;
		align-items: start;
	}
	.column {
		display: flex;
		flex-direction: column;
		gap: 8px;
		min-width: 0;
	}
	.pick {
		cursor: pointer;
	}
	.pick:hover td {
		background: var(--card);
	}
	.pick.chosen td {
		background: var(--accent-soft);
	}
	.error {
		color: var(--refuse);
	}
</style>
