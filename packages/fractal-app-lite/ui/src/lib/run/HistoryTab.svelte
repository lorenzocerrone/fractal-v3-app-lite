<script>
	// The history of the project (boards O and T7): the runs and the saved versions of
	// the workflow in one list, the newest first, and under it the probes of the scans.
	// Each row says how many changes there are between its workflow and the workflow of
	// now, and that count opens the Changes view with the two. The page reads the
	// workflow of a row only when the row is in view. A row of a run opens the run; a
	// row of a version opens its changes. The name of a row is a button, so the
	// keyboard and a reader of the screen reach it; a click anywhere on the row opens
	// it too.
	import { data } from '../stores/data.svelte.js';
	import { page, fail } from '../stores/page.svelte.js';
	import { history, moreRuns, failure } from '../stores/runs.svelte.js';
	import { select, openRun } from '../stores/selection.svelte.js';
	import { flow } from '../stores/workflow.svelte.js';
	import { Segmented } from '../ui/index.js';
	import { versions, readWorkflowOf } from '../versions/store.svelte.js';
	import { authorMark, historyRows, againstWords, dayTime, changesOf, showChanges } from '../versions/versions.js';
	import LinkButton from './LinkButton.svelte';
	import { duration } from './times.js';
	import { TONE } from './words.js';
	import { HISTORY, RUNS, STATES, runStateOf, runStateLabel } from '../words.js';

	let filter = $state('all');
	const FILTERS = Object.entries(HISTORY.filters).map(([value, label]) => ({ value, label }));

	// Under "All", a version older than the runs on the page waits for them; the
	// versions alone are all there.
	const rows = $derived(historyRows(history.runs, versions.list, history.more && filter === 'all'));
	const shown = $derived(rows.filter((row) => filter === 'all' || (filter === 'runs') === (row.kind === 'run')));
	const now = $derived(flow.draft ? $state.snapshot(flow.draft) : null);
	// The changes against now of each row whose workflow the page read: null until then.
	const against = $derived(
		Object.fromEntries(shown.map((row) => [row.key, changesOf(versions.workflows[row.version], now)?.length ?? null]))
	);

	const total = (run, key) => (run.counts || []).reduce((sum, step) => sum + (step[key] || 0), 0);
	const time = (run) => (run.started && run.ended ? duration((new Date(run.ended) - new Date(run.started)) / 1000) : '');

	const changes = (row) => select(showChanges(row.version), { link: true });
	const open = (row) => (row.kind === 'run' ? openRun(row.of.run, { link: true }) : changes(row));

	// The workflow of a row is read when the row comes in view, and only then.
	function inView(node, id) {
		let wanted = id;
		const watch = new IntersectionObserver((entries) => {
			if (entries.some((entry) => entry.isIntersecting)) readWorkflowOf(wanted);
		});
		watch.observe(node);
		return {
			update(next) {
				wanted = next;
				watch.unobserve(node);
				watch.observe(node);
			},
			destroy: () => watch.disconnect()
		};
	}
</script>

<div class="history">
	<section class="box" data-testid="history-list">
		<div class="box-head">
			<h3>{HISTORY.list}</h3>
			<span class="grow"></span>
			<Segmented options={FILTERS} bind:value={filter} label={HISTORY.filter} size="sm" data-testid="history-filter" />
		</div>
		{#if rows.length === 0}
			<p class="muted empty" data-testid="history-empty">{HISTORY.empty}</p>
		{:else}
			<table data-testid="runs">
				<thead
					><tr
						><th>{HISTORY.what}</th><th>{HISTORY.by}</th><th>{RUNS.state}</th><th>{RUNS.started}</th><th class="num">{RUNS.time}</th><th
							class="num">{RUNS.done}</th
						><th class="num">{RUNS.failed}</th><th class="num">{RUNS.deleted}</th><th class="num" title={HISTORY.againstTitle}
							>{HISTORY.against}</th
						></tr
					></thead
				>
				<tbody>
					{#each shown as row (row.key)}
						{@const run = row.kind === 'run' ? row.of : null}
						{@const mark = authorMark(row.of.author)}
						{@const count = against[row.key]}
						<tr
							class="pick"
							class:chosen={run && history.run?.run === run.run}
							title={run ? HISTORY.openRun : HISTORY.openVersion}
							data-testid="history-row"
							data-kind={row.kind}
							data-id={row.version}
							data-number={run?.number ?? null}
							data-against={count}
							use:inView={row.version}
							onclick={() => open(row)}
						>
							<td class="what" title={run ? null : row.of.name}
								><span class="cell"
									><span class="kind">{run ? HISTORY.run : HISTORY.version}</span><button
									class="open"
									class:name={run}
									data-testid="history-open"
									aria-label="{run ? RUNS.run(run.number) : row.of.name}: {run ? HISTORY.openRun : HISTORY.openVersion}"
									onclick={(event) => {
										event.stopPropagation();
										open(row);
									}}>{run ? RUNS.run(run.number) : row.of.name}</button
									></span
								></td
							>
							<td><span class="chip {mark.kind === 'agent' ? 'accent' : ''}" title={mark.title} data-testid="history-by" data-kind={mark.kind}
									>{mark.label}</span
								></td>
							<td
								>{#if run}<span
										class="state {run.error ? 'refuse' : TONE[run.state]}"
										title={run.error ? `${failure(run)}: ${run.error}` : ''}
										data-state={runStateOf(run)}>{runStateLabel(run)}</span
									>{/if}</td
							>
							<td class="nowrap">{dayTime(row.time)}</td>
							<td class="num nowrap">{run ? time(run) : ''}</td>
							<td class="num">{run ? total(run, 'done') || '' : ''}</td>
							<td class="num failed">{run ? total(run, 'failed') || '' : ''}</td>
							<td class="num">{run?.deleted || ''}</td>
							<td class="num nowrap"
								>{#if count === null}<span class="muted">…</span>{:else}<LinkButton
										title={HISTORY.openChanges}
										data-testid="history-against"
										data-count={count}
										onclick={(event) => {
											event.stopPropagation();
											changes(row);
										}}>{againstWords(count)}</LinkButton
									>{/if}</td
							>
						</tr>
					{/each}
				</tbody>
			</table>
			{#if history.more}
				<div class="more"><LinkButton onclick={() => moreRuns(page.name).catch(fail)}>{HISTORY.more}</LinkButton></div>
			{/if}
		{/if}
	</section>

	<section class="box" data-testid="history-scans">
		<div class="box-head"><h3>{HISTORY.scans}</h3></div>
		{#if data.probes.length === 0}
			<p class="muted small empty">{RUNS.noProbe}</p>
		{:else}
			<table data-testid="probes">
				<thead
					><tr
						><th>{RUNS.scan}</th><th>{RUNS.state}</th><th>{RUNS.ended}</th><th class="num">{STATES.new.label}</th><th class="num"
							>{RUNS.changed}</th
						><th class="num">{RUNS.same}</th><th class="num">{RUNS.notSeen}</th></tr
					></thead
				>
				<tbody>
					{#each data.probes.slice(0, 12) as probe}
						{@const show = () => select({ step: probe.scan.id }, { link: true })}
						<tr
							class="pick"
							title={HISTORY.showScan}
							data-testid="probe-row"
							data-state={probe.state}
							onclick={show}
						>
							<td class="step"
								><span class="square" aria-hidden="true"></span><button
									class="open name"
									data-testid="probe-open"
									aria-label="{probe.scan.id}: {HISTORY.showScan}"
									onclick={(event) => {
										event.stopPropagation();
										show();
									}}>{probe.scan.id}</button
								></td
							>
							<td><span class="state {TONE[probe.state]}" title={probe.error || ''}>{HISTORY.probeStates[probe.state] ?? probe.state}</span></td>
							<td class="nowrap">{dayTime(probe.ended)}</td>
							<td class="num" data-count="new">{probe.result?.new.length || ''}</td>
							<td class="num" data-count="changed">{probe.result?.changed.length || ''}</td>
							<td class="num" data-count="same">{probe.result?.same || ''}</td>
							<td class="num" data-count="not_seen">{probe.result?.not_seen.length || ''}</td>
						</tr>
						{#if probe.error}
							<tr><td colspan="7"><pre class="error">{probe.error}</pre></td></tr>
						{/if}
					{/each}
				</tbody>
			</table>
		{/if}
	</section>
</div>

<style>
	/* The list over the whole width; under it, the scans at the left, and room at the
	   right for the comparisons of a later step, when the centre is wide enough. */
	.history {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(100%, 520px), 1fr));
		gap: 14px;
		align-items: start;
	}
	.history > :first-child {
		grid-column: 1 / -1;
	}
	.box {
		min-width: 0;
		overflow-x: auto;
		border: 1px solid var(--line);
		border-radius: var(--radius);
		background: var(--card);
		padding: 0 0 6px;
	}
	.box-head {
		display: flex;
		align-items: center;
		gap: 10px;
		min-height: 40px;
		padding: 4px 12px;
	}
	.box-head h3 {
		font-weight: var(--weight-title);
	}
	.empty {
		margin: 4px 12px 8px;
	}
	/* The table of T1: the heads in small capitals, a line between two rows. */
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
	th:first-child,
	td:first-child {
		padding-left: 12px;
	}
	th:last-child,
	td:last-child {
		padding-right: 12px;
	}
	td {
		height: 30px;
		padding: 3px 8px;
		vertical-align: middle;
		white-space: nowrap;
		border-bottom: none;
		border-top: 1px solid var(--line);
		font-variant-numeric: tabular-nums;
	}
	/* What takes the room that the other columns leave, and some room always: a long
	   name cuts its own text, and a narrow centre scrolls the table sideways. */
	.what {
		width: 100%;
		min-width: 150px;
		max-width: 0;
	}
	.cell {
		display: flex;
		align-items: baseline;
		min-width: 0;
	}
	.cell .kind {
		flex: none;
		margin-right: 6px;
	}
	.cell .open {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.kind {
		display: inline-block;
		min-width: 64px;
		font-size: var(--text-xs);
		font-weight: var(--weight-bold);
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: var(--muted);
	}
	.name {
		font-weight: var(--weight-bold);
	}
	.nowrap {
		white-space: nowrap;
	}
	.state {
		font-weight: var(--weight-bold);
	}
	.state.ok {
		color: var(--ok);
	}
	.state.warn {
		color: var(--warn);
	}
	.state.refuse,
	.failed {
		color: var(--refuse);
	}
	.state.accent {
		color: var(--ink);
	}
	.step {
		white-space: nowrap;
	}
	.square {
		display: inline-block;
		width: 9px;
		height: 9px;
		margin-right: 7px;
		border-radius: 2px;
		background: var(--offer);
	}
	.pick {
		cursor: pointer;
	}
	.pick:hover td {
		background: var(--band);
	}
	/* The name of a row is a button that reads as the text of the row. */
	.open {
		border: none;
		background: none;
		padding: 0;
		font: inherit;
		color: inherit;
		text-align: left;
		cursor: pointer;
	}
	/* The ring of the focus inside the button: the cell cuts what is outside it. */
	.open:focus-visible {
		outline-offset: -2px;
	}
	.open.name {
		font-weight: var(--weight-bold);
	}
	.pick.chosen td {
		background: var(--centre);
	}
	.more {
		padding: 6px 12px 2px;
		border-top: 1px solid var(--line);
	}
	.error {
		color: var(--refuse);
	}
</style>
