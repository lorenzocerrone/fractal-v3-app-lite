<script>
	// The next run, before it starts: what a run request would do for each step, why,
	// with the time of its jobs, the nodes that it removes or creates again, and each reason
	// why it is refused. While a run goes on, a label says that the plan moves with it.
	// It is in the centre with the workflow, and in the drawer of the runs.
	import { lens, look } from '../stores/lens.svelte.js';
	import { nodeKey } from '../stores/query.js';
	import { history } from '../stores/runs.svelte.js';
	import { select } from '../stores/selection.svelte.js';
	import { flow } from '../stores/workflow.svelte.js';
	import { stepColourOf } from '../ui/index.js';
	import { lastRun } from './lastRun.svelte.js';
	import LinkButton from './LinkButton.svelte';
	import { why } from './reasons.js';
	import { GROUPS, planTotals, fates } from './runButton.js';
	import { timeOf, duration } from './times.js';
	import { STATES, RUNS, RUN_EXTRA, WORKFLOW_VIEW, REASONS, countsOf, where } from '../words.js';

	// `errors`: say the error of the workflow; the centre says it above the view.
	let { errors = true } = $props();

	let shown = $state({}); // the groups of nodes that are open
	let opened = $state({}); // the steps whose reasons are all in view, by their id
	// The columns of the counts, in the order that they had: to run, exist, queued.
	const PLAN_COUNTS = countsOf('jobs', 'exist', 'waiting', 'blocked', 'refused');

	const preview = $derived(flow.preview?.preview);
	const groups = $derived(fates(flow.preview)); // the nodes that the run removes, by what happens to them
	const check = $derived(flow.preview?.check || []);
	const active = $derived(history.runs.find((one) => one.state === 'active'));
	const nothing = $derived(Boolean(planTotals(flow.preview)?.nothing));
	const notMade = $derived([
		...(preview?.blocked || []).map((one) => ['blocked', one]),
		...(preview?.refused || []).map((one) => ['refused', one])
	]);

	// The time of the jobs of a step in the next run, from the last run: in seconds,
	// or null.
	const timeOfStep = (step) => timeOf({ [step.step]: (step.jobs || 0) + (step.waiting || 0) }, lastRun.times);

	// Why each step has jobs, from the reasons of the server, by the id of the step. A
	// step names another by its name, as the list of the steps does.
	const reasons = $derived(new Map((flow.preview?.step_reasons || []).map((one) => [one.step, one])));
	const nameOf = (id) => {
		const found = flow.draft?.steps.find((one) => one.id === id);
		return found?.name || id;
	};

	function showInTree() {
		look('next');
		lens.only = true;
	}
</script>

<div class="plan" class:stale={flow.stale} data-testid="plan">
	<div class="column">
		{#if active}<div class="during small" data-testid="plan-during-run" data-run={active.number} title={WORKFLOW_VIEW.duringTitle}
				>{WORKFLOW_VIEW.during(active.number)}</div
			>{/if}
		{#if errors && flow.preview?.error}
			<div class="notice">{flow.preview.error}</div>
		{/if}
		{#each check as reason}
			<div class="notice warn small" data-testid="plan-reason">{reason}</div>
		{/each}
		{#if preview}
			{#if nothing && !check.length}
				<div class="notice ok">The dataset has what the workflow requires: a run changes nothing.</div>
			{/if}
			<table>
				<thead>
					<tr
						><th>{RUNS.step}</th><th title={REASONS.whyTitle}>{REASONS.why}</th>{#each PLAN_COUNTS as one (one.key)}<th class="num" data-state={one.state} title={one.title}
								>{STATES[one.state].label}</th
							>{/each}<th
							data-state="current"
							title={STATES.current.title}>{STATES.current.label}</th
						><th class="num" title={WORKFLOW_VIEW.timeTitle}>{RUNS.time}</th></tr
					>
				</thead>
				<tbody>
					{#each preview.steps as step}
						{@const seconds = timeOfStep(step)}
						{@const told = why(reasons.get(step.step), nameOf)}
						{@const open = Boolean(opened[step.step])}
						<tr class="pick" onclick={() => select({ step: step.step }, { link: true })} title="show the step in the editor">
							<td class="step" style:--step={stepColourOf(flow.draft, step.step)}><span class="square" aria-hidden="true"></span><LinkButton
									data-testid="plan-step"
									title="show the step in the editor"
									onclick={() => select({ step: step.step }, { link: true })}>{step.step}</LinkButton
								></td>
							<td class="why" data-testid="plan-why" data-more={told.more || null} title={told.title || null}>
								<span class="unseen">{told.words}</span>
								<span aria-hidden="true"
									>{#each open ? told.parts : told.shown as part, index}{#if index}<span class="muted">{', '}</span>{/if}<span
											data-testid="plan-why-part"
											data-kind={part.kind}
											data-name={part.name}
											data-jobs={part.jobs}
											>{part.text}{#if part.values}<span class="muted">{' · '}</span><span class="values"
													>{open ? part.whole : part.values}</span
												>{/if}{#if part.partial}<span class="muted">{` · ${REASONS.jobs(part.jobs)}`}</span>{/if}</span
										>{/each}{#if open && reasons.get(step.step)?.more}<span class="muted"
											>{`, ${REASONS.left(reasons.get(step.step).more)}`}</span
										>{/if}</span
								>
								{#if told.more}
									<button
										class="quiet more"
										data-testid="plan-why-more"
										aria-expanded={open}
										title={open ? REASONS.lessTitle : REASONS.moreTitle}
										onclick={(event) => {
											event.stopPropagation();
											opened[step.step] = !open;
										}}>{open ? REASONS.less : REASONS.more(told.more)}</button
									>
								{/if}
							</td>
							{#each PLAN_COUNTS as one (one.key)}<td class="num" data-state={one.state}>{step[one.key] || ''}</td>{/each}
							<td class="ok" data-state="current">{step.closed ? RUNS.upToDate : ''}</td>
							<td class="num" data-testid="plan-time" data-seconds={seconds === null ? null : Math.round(seconds)}>{duration(seconds)}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		{:else if !flow.preview?.error}
			<span class="muted">…</span>
		{/if}
	</div>

	<div class="column">
		{#if preview}
			{#each GROUPS as [group, kind, label, about, state]}
				{#if groups[group].length}
					<div class="group">
						<button class="quiet" aria-expanded={Boolean(shown[group])} onclick={() => (shown[group] = !shown[group])}
							>{shown[group] ? '▾' : '▸'}</button
						>
						<span class="chip {kind}" data-testid="plan-group" data-group={group} data-state={state} data-count={groups[group].length}
							>{groups[group].length} nodes {label}</span
						>
						<span class="muted small">{about}</span>
						{#if shown[group]}
							<div class="mono refs">
								{#each groups[group].slice(0, 200) as ref}
									<LinkButton onclick={() => select({ node: nodeKey(ref) }, { link: true })}>{where(ref)}</LinkButton>
								{/each}
								{#if groups[group].length > 200}<div>… and {groups[group].length - 200} more</div>{/if}
							</div>
						{/if}
					</div>
				{/if}
			{/each}
			{#if flow.preview.clears}
				<div class="group">
					<span class="chip temp">{flow.preview.clears} nodes cleared</span>
					<span class="muted small">Nodes of a temporary step whose data no later job needs.</span>
				</div>
			{/if}
			{#if (flow.preview.new || []).length || flow.preview.new_more}
				<div class="group">
					<span class="chip accent">{flow.preview.new.length + (flow.preview.new_more || 0)} nodes created</span>
					<span class="muted small">Each is in the tree of the dataset before it exists.</span>
				</div>
			{/if}
			{#each flow.preview.unpredicted || [] as one}
				<div class="muted small">
					{one.step} · {one.output}: the task says which {one.type} nodes it creates when it runs.
				</div>
			{/each}
			{#if !nothing}
				<div><button class="quiet" onclick={showInTree}>{RUN_EXTRA.showNodes}</button></div>
			{/if}
			{#each notMade.slice(0, 8) as [kind, one]}
				<div class="small" data-testid="plan-not-made">
					<span class="chip {kind === 'blocked' ? 'warn' : 'refuse'}" data-state={kind} title={STATES[kind].title}>{STATES[kind].label}</span>
					<LinkButton onclick={() => select({ step: one.step }, { link: true })}>{one.step}</LinkButton>
					on
					<LinkButton class="mono" onclick={() => select({ node: nodeKey(one.primary) }, { link: true })}
						>{where(one.primary)}</LinkButton
					>: {one.text}
				</div>
			{/each}
			{#if notMade.length > 8}
				<div class="muted small">… and {notMade.length - 8} more candidates with no job.</div>
			{/if}
		{/if}
	</div>
</div>

<style>
	/* The table, and the nodes beside it; under it where the two do not fit side by side. */
	.plan {
		display: flex;
		flex-wrap: wrap;
		gap: 16px;
		align-items: flex-start;
	}
	.plan.stale {
		opacity: 0.6;
	}
	.column {
		flex: 1 1 260px;
		display: flex;
		flex-direction: column;
		gap: 8px;
		min-width: 0;
	}
	.column:first-child {
		flex-basis: 600px;
		overflow-x: auto;
	}
	.group {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
	}
	.refs {
		flex-basis: 100%;
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		max-height: 180px;
		overflow: auto;
		padding-left: 24px;
		color: var(--muted);
	}
	/* The table of T1: the heads in small capitals, a line between two rows, the
	   name of a step bold beside the square of its colour. */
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
	}
	/* The reasons of a step, short: the whole is in the title. */
	td.why {
		max-width: 360px;
		color: var(--ink-2);
	}
	.values {
		white-space: nowrap;
	}
	.why .more {
		margin-left: 4px;
		padding: 0 4px;
		font-size: var(--text-sm);
	}
	/* Words for a reader of the screen only: the cell whole, values not cut. */
	.unseen {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}
	.square {
		display: inline-block;
		width: 9px;
		height: 9px;
		margin-right: 7px;
		border-radius: 2px;
		background: var(--step);
	}
	.pick {
		cursor: pointer;
	}
	.pick:hover td {
		background: var(--band);
	}
	/* The plan while a run goes on: the pale petrol of what runs, with dark words. */
	.during {
		align-self: flex-start;
		padding: 2px 8px;
		border-radius: var(--radius-sm);
		background: var(--accent-soft);
		color: var(--ink);
	}
	.ok {
		color: var(--state-exists);
	}
</style>
