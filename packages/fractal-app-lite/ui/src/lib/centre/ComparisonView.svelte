<script module>
	// Whether the view is built: the centre shows it for `show=comparison`
	// (`centre/views.js`).
	export const filled = true;
</script>

<script>
	// A comparison of two results in the centre (boards R and T9): the comparison of
	// the selection, with its two viewers and the choice (`compare/Comparison.svelte`),
	// and what differs between A and B. Each side is a node, a node says the run that
	// made it, and a run holds its workflow: the parameters that differ between the
	// two workflows (`diff.js`), and a link to their changes. The status line and the
	// history open it; the centre never opens one by itself, and a choice does not
	// move the centre.
	import { untrack } from 'svelte';
	import Comparison from '../compare/Comparison.svelte';
	import { compared, comparisonsHeld, followComparisons, putComparison, readAllComparisons } from '../compare/store.svelte.js';
	import { SIDES, differs, madeOf, valuesOf } from '../compare/comparison.js';
	import { api } from '../api.js';
	import LinkButton from '../run/LinkButton.svelte';
	import { data } from '../stores/data.svelte.js';
	import { page, path } from '../stores/page.svelte.js';
	import { history } from '../stores/runs.svelte.js';
	import { selection, select, openRun } from '../stores/selection.svelte.js';
	import { flow } from '../stores/workflow.svelte.js';
	import { stepColour } from '../ui/index.js';
	import { versions, followVersions } from '../versions/store.svelte.js';
	import { runVersion, sideOf, showChanges } from '../versions/versions.js';
	import { COMPARISON } from '../words.js';

	followComparisons();
	// The list of the versions: the names of the runs.
	$effect(() => untrack(followVersions));

	const id = $derived(selection.comparison);
	const all = $derived(comparisonsHeld());
	const comparison = $derived(all?.find((one) => one.id === id) ?? null);

	// The node record of each side, and the run and the step that made it.
	const made = $derived(
		comparison
			? SIDES.map(({ key, letter }) => {
					const path = comparison[key].node;
					const node = data.nodes.find((one) => one.path === path && !one.id) ?? data.nodes.find((one) => one.path === path);
					return { key, letter, ...madeOf(node, flow.draft?.steps ?? []) };
				})
			: []
	);
	// The workflow of the run of each side: the one that the page holds, or read here
	// one time. `false`: it did not come, and the box says so.
	let read = $state({});
	const asking = new Set();
	function readRun(id) {
		if (id in versions.workflows || id in read || asking.has(id)) return;
		const name = page.name;
		asking.add(id);
		api
			.get(path(`/versions/${encodeURIComponent(id)}`))
			.then(
				(one) => name === page.name && (read = { ...read, [id]: one.workflow }),
				() => name === page.name && (read = { ...read, [id]: false })
			)
			.finally(() => asking.delete(id));
	}
	$effect(() => {
		for (const side of made) if (side.run) untrack(() => readRun(runVersion(side.run)));
	});
	const workflowOf = (run) => versions.workflows[runVersion(run)] ?? read[runVersion(run)] ?? null;
	const found = $derived(comparison ? differs(made.map((side) => ({ ...side, workflow: side.run ? workflowOf(side.run) : null }))) : null);
	const runLabel = (run) => sideOf(runVersion(run), history.runs, versions.list).label;
	// The head of each side: the values that differ, and the run that made it.
	const about = $derived(
		Object.fromEntries(
			made.map((side) => [
				side.key,
				{ values: found?.state === 'ready' ? valuesOf(found.rows, side.key, side.step) : [], run: side.run ? { id: side.run, label: runLabel(side.run) } : null }
			])
		)
	);
	const runs = $derived(made.map((side) => side.run));
</script>

<div class="view" data-testid="comparison-view">
	{#if comparison}
		{#key comparison.id}
			<Comparison
				dataset={page.name}
				{comparison}
				{about}
				onchosen={putComparison}
				onstale={readAllComparisons}
				onrun={(run) => openRun(run, { link: true })}
				onall={() => select({ show: 'history' }, { link: true })}
			>
				<section class="box" data-testid="compare-differs" data-state={found.state} data-rows={found.rows.length} data-more={found.more}>
					<div class="box-head">
						<h3 title={COMPARISON.differsTitle}>{COMPARISON.differs}</h3>
						<span class="grow"></span>
						{#if found.state === 'ready'}
							<span class="muted"
								>{#if found.sameRun}{`${COMPARISON.sameRun(runLabel(runs[0]))} · `}{/if}{found.more
									? COMPARISON.more(found.more)
									: COMPARISON.nothingElse}</span
							>
							{#if !found.sameRun}
								<LinkButton
									title={COMPARISON.changesTitle}
									data-testid="compare-changes"
									onclick={() => select(showChanges(runVersion(runs[0]), runVersion(runs[1])), { link: true })}
									>{COMPARISON.changes}</LinkButton
								>
							{/if}
						{/if}
					</div>
					{#if found.state === 'no-run'}
						<p class="muted empty" title={COMPARISON.noRunTitle} data-testid="compare-no-run">{COMPARISON.noRun(found.missing)}</p>
					{:else if found.state === 'unread'}
						<p class="muted empty" data-testid="compare-unread">{COMPARISON.unread(found.missing)}</p>
					{:else if found.state === 'reading'}
						<p class="muted empty">{COMPARISON.reading}</p>
					{:else if found.rows.length === 0}
						<p class="muted empty">{COMPARISON.same}</p>
					{:else}
						<table>
							<thead
								><tr
									><th>{COMPARISON.step}</th><th>{COMPARISON.parameter}</th><th class="num">A</th><th class="num">B</th></tr
								></thead
							>
							<tbody>
								{#each found.rows as row, at (at)}
									<tr data-testid="compare-differ" data-parameter={row.parameter}>
										<td class="steps"
											>{#each row.steps as step, place (step.id)}{#if place}<span class="muted or">/</span>{/if}<span class="step"
													><span class="square" style:background={stepColour(step.index, step.id)} aria-hidden="true"></span>{step.name}</span
												>{/each}</td
										>
										<td class="mono">{row.parameter}</td>
										<td class="num" data-side="a">{row.a}</td>
										<td class="num" data-side="b"><b>{row.b}</b></td>
									</tr>
								{/each}
							</tbody>
						</table>
					{/if}
				</section>
			</Comparison>
		{/key}
	{:else if all && compared.dataset === page.name}
		<p class="empty" data-testid="no-comparison">{COMPARISON.missing(id ?? '')}</p>
	{:else}
		<p class="empty muted">{COMPARISON.loading}</p>
	{/if}
</div>

<style>
	.view {
		flex: 1;
		min-height: 0;
		min-width: 0;
		display: flex;
		flex-direction: column;
	}
	.empty {
		margin: 0;
		padding: 24px 16px;
		text-align: center;
		color: var(--muted);
	}
	/* The box of T9: a head, and a table with its heads in small capitals. */
	.box {
		flex: none;
		min-width: 0;
		overflow-x: auto;
		border: 1px solid var(--line);
		border-radius: var(--radius);
		background: var(--card);
	}
	.box-head {
		display: flex;
		align-items: center;
		gap: 10px;
		min-height: 36px;
		padding: 0 14px;
		border-bottom: 1px solid var(--line);
		white-space: nowrap;
	}
	.box-head h3 {
		margin: 0;
		font-size: var(--text-md);
		font-weight: var(--weight-title);
	}
	.box .empty {
		padding: 10px 14px;
		text-align: left;
	}
	table {
		margin: 4px 0 8px;
	}
	th {
		height: 26px;
		padding: 0 8px;
		vertical-align: middle;
		font-size: var(--text-xs);
		font-weight: var(--weight-bold);
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: var(--muted);
		border-bottom: none;
	}
	th:first-child,
	td:first-child {
		padding-left: 14px;
	}
	th:last-child,
	td:last-child {
		padding-right: 14px;
	}
	td {
		height: 32px;
		padding: 3px 8px;
		vertical-align: middle;
		border-bottom: none;
		border-top: 1px solid var(--line);
		font-variant-numeric: tabular-nums;
		/* A value that changed: the pale petrol. */
		background: var(--accent-soft);
	}
	.steps {
		width: 50%;
	}
	.step {
		display: inline-flex;
		align-items: center;
		gap: 7px;
		font-weight: var(--weight-bold);
	}
	.or {
		margin: 0 7px;
	}
	.square {
		flex: none;
		width: 9px;
		height: 9px;
		border-radius: 2px;
	}
</style>
