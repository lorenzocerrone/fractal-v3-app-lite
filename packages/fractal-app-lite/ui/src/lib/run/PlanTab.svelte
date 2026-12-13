<script>
	// The next run, before it starts: what a run request would do for each step, the
	// nodes that it removes or creates again, and each reason why it is refused.
	import { lens, look } from '../stores/lens.svelte.js';
	import { nodeKey } from '../stores/query.js';
	import { history } from '../stores/runs.svelte.js';
	import { select } from '../stores/selection.svelte.js';
	import { flow } from '../stores/workflow.svelte.js';
	import { GROUPS, planTotals, fates } from './runButton.js';
	import { STATES, RUNS, RUN_EXTRA, countsOf, where } from '../words.js';

	let shown = $state({}); // the groups of nodes that are open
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

	function showInTree() {
		look('next');
		lens.only = true;
	}
</script>

<div class="plan" class:stale={flow.stale} data-testid="plan">
	<div class="column">
		{#if active}<div class="notice ok small">Run {active.number} is active: the plan is of the run after it.</div>{/if}
		{#if flow.preview?.error}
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
						><th>{RUNS.step}</th>{#each PLAN_COUNTS as one (one.key)}<th class="num" data-state={one.state} title={one.title}
								>{STATES[one.state].label}</th
							>{/each}<th
							data-state="current"
							title={STATES.current.title}>{STATES.current.label}</th
						></tr
					>
				</thead>
				<tbody>
					{#each preview.steps as step}
						<tr class="pick" onclick={() => select({ step: step.step }, { link: true })} title="show the step in the editor">
							<td>{step.step}</td>
							{#each PLAN_COUNTS as one (one.key)}<td class="num" data-state={one.state}>{step[one.key] || ''}</td>{/each}
							<td class="ok" data-state="current">{step.closed ? RUNS.upToDate : ''}</td>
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
									<button class="link" onclick={() => select({ node: nodeKey(ref) }, { link: true })}>{where(ref)}</button>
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
					<button class="link" onclick={() => select({ step: one.step }, { link: true })}>{one.step}</button>
					on
					<button class="link mono" onclick={() => select({ node: nodeKey(one.primary) }, { link: true })}
						>{where(one.primary)}</button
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
	.plan {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
		gap: 16px;
		align-items: start;
	}
	.plan.stale {
		opacity: 0.6;
	}
	.column {
		display: flex;
		flex-direction: column;
		gap: 8px;
		min-width: 0;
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
	.pick {
		cursor: pointer;
	}
	.pick:hover td {
		background: var(--card);
	}
	.link {
		border: none;
		background: none;
		padding: 0;
		color: var(--accent);
		cursor: pointer;
		text-align: left;
	}
	.link:hover {
		text-decoration: underline;
	}
	.ok {
		color: var(--state-exists);
	}
</style>
