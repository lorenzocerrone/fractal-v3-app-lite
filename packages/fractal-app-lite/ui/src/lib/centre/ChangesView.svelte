<script module>
	// Whether the view is built: the centre shows it for `show=changes`
	// (`centre/views.js`).
	export const filled = true;
</script>

<script>
	// The changes between two workflows (boards P and T8), the two sides of `with`: a
	// run, a saved version, the workflow before a write of an agent, or the workflow
	// of now. The head chooses the two sides. The
	// graph of the second side has a mark on each step ("same", "changed · 2",
	// "added"), and the steps that it does not hold are listed beside it. Under it, what
	// changed, part by part (`ChangeList`). When one side is the workflow of now, the
	// other can take its place ("Restore"), with what the next run would do then: the
	// preview of the old workflow. A restore is one change that undo takes back; the
	// server refuses it when another wrote the workflow since the page read it.
	import { untrack } from 'svelte';
	import Dag from '../Dag.svelte';
	import LinkButton from '../run/LinkButton.svelte';
	import { lastRun, followLastRun } from '../run/lastRun.svelte.js';
	import { planTotals } from '../run/runButton.js';
	import { timeOf, planCounts, roughly } from '../run/times.js';
	import { api } from '../api.js';
	import { page, path, fail } from '../stores/page.svelte.js';
	import { sidesOfWith, withOf } from '../stores/query.js';
	import { history } from '../stores/runs.svelte.js';
	import { data } from '../stores/data.svelte.js';
	import { selection, select } from '../stores/selection.svelte.js';
	import { flow, heldSide } from '../stores/workflow.svelte.js';
	import { scanColour, stepColourOf } from '../ui/index.js';
	import ChangeList from '../versions/ChangeList.svelte';
	import { versions, followVersions, readWorkflowOf, restoreVersion } from '../versions/store.svelte.js';
	import { NOW, sideOf, dayTime, changesOf, marksOf, removedOf } from '../versions/versions.js';
	import { normal } from '../workflow/normal.js';
	import { CHANGES, WORKFLOW_VIEW, STATES, RUNS } from '../words.js';

	// The list of the versions, for the names of the sides and the choice of them.
	$effect(() => untrack(followVersions));
	// The times of the jobs of the last run, for the time of a restore.
	$effect(() => followLastRun(history.runs, history.run));

	const sides = $derived(sidesOfWith(selection.with) ?? [null, null]);
	const [fromId, toId] = $derived(sides);
	// A side can be the workflow before a write of an agent, which the page holds in
	// memory (step A2, `heldSide`). Its label is a whole phrase ("the workflow before
	// Claude · 17:38"): the restore says it as it is.
	const sideOfAny = (id) => heldSide(id)?.side ?? sideOf(id, history.runs, versions.list);
	const from = $derived(fromId ? sideOfAny(fromId) : null);
	const to = $derived(toId ? sideOfAny(toId) : null);

	const now = $derived(flow.draft ? $state.snapshot(flow.draft) : null);
	const workflowOf = (id) => (id === NOW ? now : heldSide(id) ? heldSide(id).workflow : (versions.workflows[id] ?? null));
	$effect(() => {
		for (const id of sides) if (id && id !== NOW && !heldSide(id)) readWorkflowOf(id);
	});
	const before = $derived(fromId ? workflowOf(fromId) : null);
	const after = $derived(toId ? workflowOf(toId) : null);
	const changes = $derived(changesOf(before, after));
	const marks = $derived(changes ? marksOf(changes) : null);
	const removed = $derived(changes ? removedOf(changes) : []);
	const unknown = $derived(versions.list !== null && [from, to].some((side) => side && !side.known));

	// The choice of a side: the workflow of now, then each run and each version, the
	// newest first.
	const choices = $derived([
		{ id: NOW, label: CHANGES.now },
		...(versions.list || []).map((one) => {
			const side = sideOf(one.id, history.runs, versions.list);
			return { id: one.id, label: `${side.label} · ${dayTime(side.time)}` };
		})
	]);
	const choose = (which, id) => select({ with: which === 'from' ? withOf(id, toId) : withOf(fromId, id) }, { link: true });

	// The side that a restore brings back: the one that is not the workflow of now,
	// when the other one is.
	const old = $derived(fromId === NOW && toId !== NOW ? to : toId === NOW && fromId !== NOW ? from : null);
	const oldWorkflow = $derived(old ? workflowOf(old.id) : null);

	// What the next run does after a restore: the preview of the old workflow. It is
	// read again when the dataset changes (a sync, a run that ended: its nodes, the last
	// run); not while a run goes on, which changes the nodes at each job. A read that
	// failed is asked again at the next change.
	let cost = $state(null); // { id, answer } of the side, or null while it reads
	let reading = 0;
	const running = $derived(history.runs.some((one) => one.state === 'active'));
	$effect(() => {
		const id = old?.id ?? null;
		const workflow = oldWorkflow;
		data.nodes;
		lastRun.run;
		if (!id || !workflow || !page.name || running) return;
		untrack(() => {
			const mine = ++reading;
			if (cost?.id !== id) cost = null;
			api
				.post(path('/preview'), { workflow: normal(workflow), new: true })
				.then((answer) => mine === reading && (cost = { id, answer }))
				.catch((error) => mine === reading && fail(error));
		});
	});
	const totals = $derived(cost && cost.id === old?.id ? planTotals(cost.answer) : null);
	const seconds = $derived(totals?.work ? timeOf(planCounts(cost.answer), lastRun.times) : null);
	// The rest of the cost in a few words: the steps that come back, the nodes made again.
	const rest = $derived(
		totals
			? [
					...(old.id === fromId ? removed : changes.filter((one) => one.change === 'added' && one.kind === 'step')).map((one) =>
						CHANGES.back(one.name)
					),
					totals.overwrite ? CHANGES.again(totals.overwrite) : '',
					totals.deletes ? CHANGES.deletes(totals.deletes) : ''
				].filter(Boolean)
			: []
	);
	let plan = $state(false);

	// The answer of the last restore, for the side that it was of.
	let outcome = $state(null); // { id, state, author }
	let restoring = $state(false);
	async function restore() {
		if (!old || !oldWorkflow || restoring) return;
		restoring = true;
		const id = old.id;
		const answer = await restoreVersion(id, $state.snapshot(oldWorkflow));
		outcome = { id, ...answer };
		restoring = false;
	}
	$effect(() => {
		// Other sides: the answer was of the ones before.
		if (outcome && outcome.id !== old?.id) outcome = null;
	});

	// Export: the side that a restore brings back, else the first side.
	const exported = $derived(old ?? from);
	const exportedWorkflow = $derived(exported ? workflowOf(exported.id) : null);
	function exportFile() {
		const side = exported;
		const workflow = exportedWorkflow;
		if (!workflow) return;
		const link = document.createElement('a');
		link.href = URL.createObjectURL(new Blob([JSON.stringify(normal(workflow), null, 2)], { type: 'application/json' }));
		link.download = `${page.name}-${side.label.toLowerCase().replaceAll(' ', '-')}-workflow.json`;
		link.click();
		URL.revokeObjectURL(link.href);
	}

	const inDraft = (id) => [...(flow.draft?.steps || []), ...(flow.draft?.scans || [])].some((one) => one.id === id);
	// A side in a sentence: "run 11", a version by its name, "the workflow of now".
	const short = (side) => (side.now ? CHANGES.nowLong : side.id.startsWith('run-') ? side.label.toLowerCase() : side.label);
</script>

<div class="view" data-testid="changes-view" data-from={fromId} data-to={toId} data-count={changes?.length ?? null}>
	<div class="head">
		<h2 class="text-title-xl">{CHANGES.title}</h2>
		{#if changes}<span class="muted" data-testid="changes-count">{CHANGES.count(changes.length)}</span>{/if}
		<span class="grow"></span>
		{#if from && to}
			<select aria-label={CHANGES.from} data-testid="changes-from" value={fromId} onchange={(event) => choose('from', event.currentTarget.value)}>
				{#if !choices.some((one) => one.id === fromId)}<option value={fromId}>{from.label}</option>{/if}
				{#each choices as one (one.id)}<option value={one.id}>{one.label}</option>{/each}
			</select>
			<span class="muted" aria-hidden="true">→</span>
			<select aria-label={CHANGES.to} data-testid="changes-to" value={toId} onchange={(event) => choose('to', event.currentTarget.value)}>
				{#if !choices.some((one) => one.id === toId)}<option value={toId}>{to.label}</option>{/if}
				{#each choices as one (one.id)}<option value={one.id}>{one.label}</option>{/each}
			</select>
		{/if}
		<button title={CHANGES.exportTitle} disabled={!exportedWorkflow} onclick={exportFile}>{CHANGES.export}</button>
		<button title={CHANGES.historyTitle} data-testid="changes-history" onclick={() => select({ show: 'history' }, { link: true })}
			>{CHANGES.history}</button
		>
	</div>

	{#if !from || !to || unknown}
		<p class="muted" data-testid="changes-unknown">{CHANGES.unknown}</p>
	{:else if !changes}
		<p class="muted">{CHANGES.reading}</p>
	{:else}
		<section class="box canvas" aria-label={CHANGES.graph} data-testid="changes-graph">
			{#if removed.length}
				<ul class="removed" title={CHANGES.removedTitle} data-testid="changes-removed">
					{#each removed as one (one.id)}
						<li data-id={one.id}
							><span class="chip offer">{CHANGES.marks.removed}</span>
							<span class="square" style:--step={one.kind === 'step' ? stepColourOf(before, one.id) : scanColour(one.id)} aria-hidden="true"
							></span><s>{one.name}</s></li
						>
					{/each}
				</ul>
			{/if}
			<Dag workflow={after} {marks} removed={removed.length} direction="right" onselect={(id) => inDraft(id) && select({ step: id })} />
		</section>

		<div class="below">
			<section class="box">
				<div class="box-head">
					<h3>{CHANGES.what}</h3>
					<span class="grow"></span>
					<span class="muted small">{short(from)} → {short(to)}</span>
				</div>
				{#if changes.length}
					<ChangeList {changes} {before} {after} from={from.label} to={to.label} />
				{:else}
					<p class="muted same" data-testid="changes-same">{CHANGES.same}</p>
				{/if}
			</section>

			{#if old && (changes.length || outcome)}
				<section class="box restore" data-testid="changes-restore" data-side={old.id}>
					<div class="restore-line">
						<span class="label">{CHANGES.restoreOf(short(old))}</span>
						{#if totals}
							<b data-testid="restore-cost" data-jobs={totals.work}
								>{totals.work ? WORKFLOW_VIEW.jobs(totals.work) : CHANGES.nothing}{#if seconds !== null}{' · '}{roughly(seconds)}{/if}</b
							>
							{#if rest.length}<span class="muted">{rest.join(' · ')}</span>{/if}
						{:else}
							<span class="muted">…</span>
						{/if}
						<span class="grow"></span>
						{#if totals?.work}
							<LinkButton title={CHANGES.planTitle} aria-expanded={plan} data-testid="restore-plan-toggle" onclick={() => (plan = !plan)}
								>{plan ? CHANGES.hidePlan : CHANGES.showPlan}</LinkButton
							>
						{/if}
						<button
							class="primary"
							data-testid="restore"
							disabled={!changes.length || restoring || !!flow.theirs}
							title={flow.theirs ? CHANGES.restoreHeld : CHANGES.restoreTitle}
							onclick={restore}>{old.held ? CHANGES.restoreOf(short(old)) : CHANGES.restore(short(old))}</button
						>
					</div>
					{#if outcome?.state === 'refused'}
						<div class="notice warn" role="alert" data-testid="restore-refused">{CHANGES.refused(outcome.author)}</div>
					{:else if outcome?.state === 'restored'}
						<div class="notice ok" role="status" data-testid="restore-done">{CHANGES.restored}</div>
					{/if}
					{#if plan && totals?.work}
						<table class="plan" data-testid="restore-plan">
							<thead
								><tr><th>{RUNS.step}</th><th class="num">{STATES.torun.label}</th><th class="num">{STATES.exists.label}</th><th class="num"
										>{STATES.blocked.label}</th
									></tr
								></thead
							>
							<tbody>
								{#each cost.answer.preview.steps as step (step.step)}
									<tr
										><td class="step" style:--step={stepColourOf(oldWorkflow, step.step)}
											><span class="square" aria-hidden="true"></span>{step.step}</td
										><td class="num">{(step.jobs || 0) + (step.waiting || 0) || ''}</td><td class="num">{step.exist || ''}</td><td class="num"
											>{step.blocked || ''}</td
										></tr
									>
								{/each}
							</tbody>
						</table>
					{/if}
				</section>
			{/if}
		</div>
	{/if}
</div>

<style>
	/* The view takes the height of the centre: the graph takes what the rest leaves,
	   and the list and the restore scroll in their box under it. */
	.view {
		flex: 1;
		display: flex;
		flex-direction: column;
		gap: 14px;
		min-width: 0;
		min-height: 0;
	}
	.view > :not(.canvas, .below) {
		flex: none;
	}
	.below {
		flex: 0 100 auto;
		min-height: 100px;
		display: flex;
		flex-direction: column;
		gap: 14px;
		overflow: auto;
	}
	.below > * {
		flex: none;
	}
	.head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px 12px;
	}
	.head h2 {
		font-weight: var(--weight-title);
		letter-spacing: -0.02em;
	}
	.head select {
		max-width: 220px;
		padding: 3px 6px;
		border-radius: 6px;
		font-weight: var(--weight-bold);
	}
	.box {
		min-width: 0;
		border: 1px solid var(--line);
		border-radius: var(--radius);
		background: var(--card);
	}
	/* The graph on a grid of dots, in the middle; it scrolls in its window when it is
	   larger. Its floor holds the graph of a usual workflow, with its legend. */
	.canvas {
		position: relative;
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
	/* The steps that the graph does not draw, above it, at the left: never over a card. */
	.removed {
		flex: none;
		align-self: flex-start;
		display: flex;
		flex-wrap: wrap;
		gap: 4px 12px;
		margin: 0;
		padding: 6px 8px;
		list-style: none;
		border: 1px solid var(--line);
		border-radius: var(--radius-sm);
		background: var(--band);
		font-size: var(--text-sm);
	}
	.removed li {
		display: flex;
		align-items: center;
		gap: 6px;
		white-space: nowrap;
	}
	.removed s {
		color: var(--muted);
		font-weight: var(--weight-bold);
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
	.same {
		margin: 0 12px 12px;
	}
	.square {
		display: inline-block;
		flex: none;
		width: 9px;
		height: 9px;
		margin-right: 7px;
		border-radius: 2px;
		background: var(--step);
	}
	.restore {
		display: flex;
		flex-direction: column;
		gap: 8px;
		padding: 10px 12px;
	}
	.restore-line {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px 14px;
	}
	.label {
		font-size: var(--text-xs);
		font-weight: var(--weight-bold);
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: var(--muted);
	}
	.plan th {
		font-size: var(--text-xs);
		font-weight: var(--weight-bold);
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: var(--muted);
	}
	.plan td {
		border-bottom: none;
		border-top: 1px solid var(--line);
	}
	.step {
		white-space: nowrap;
	}
</style>
