<script module>
	// Whether the view is built: the centre shows it for `show=workflow`
	// (`centre/views.js`).
	export const filled = true;
</script>

<script>
	// The workflow in the centre (boards F and T1): a strip of facts (the next run, what
	// exists, the last run, what changed since), the graph of the steps, and the plan of
	// the next run. The title of the outline and the count on the Run button open it. A
	// card of the graph puts its step in the editor; an edge, the argument that it feeds.
	// Under the facts, the notice of a write of an agent (step A2): a step that it
	// removed while the step was in the centre, and after a reload, the last write of
	// the workflow when an agent made it, which is all that the server keeps.
	import { tick } from 'svelte';
	import Dag from '../Dag.svelte';
	import PlanTab from '../run/PlanTab.svelte';
	import LinkButton from '../run/LinkButton.svelte';
	import { lastRun, followLastRun } from '../run/lastRun.svelte.js';
	import { planTotals, planLine, onlyScan } from '../run/runButton.js';
	import { timeOf, planCounts, roughly } from '../run/times.js';
	import { layout, set } from '../stores/layout.svelte.js';
	import { history } from '../stores/runs.svelte.js';
	import { select, openRun } from '../stores/selection.svelte.js';
	import { flow, agentWrites, removedWords, seenRemoved, seenLast } from '../stores/workflow.svelte.js';
	import AgentChanged from '../workspace/AgentChanged.svelte';
	import { StateChip } from '../ui/index.js';
	import { diff } from '../workflow/diff.js';
	import { showChanges, runVersion, when as clock } from '../versions/versions.js';
	import { runProgress } from '../workflow/graph.js';
	import { TONE } from '../run/words.js';
	import { OUTLINE, FOOT, RUNS, STATES, VERSIONS, WORKFLOW_VIEW, AGENT_CHANGED, runStateOf, runStateLabel } from '../words.js';

	$effect(() => followLastRun(history.runs, history.run));

	// The title takes the focus when a notice of an agent goes.
	let heading = $state(null);

	const check = $derived(flow.preview?.check || []);
	const totals = $derived(planTotals(flow.preview));
	const seconds = $derived(totals?.work ? timeOf(planCounts(flow.preview), lastRun.times) : null);
	// The next run in a few words: its jobs and their time, or why there is none.
	const next = $derived.by(() => {
		if (!flow.preview || flow.stale) return '…';
		if (flow.preview.error) return RUNS.invalid;
		if (onlyScan(check)) return RUNS.scanFirst;
		if (check.length) return RUNS.cannotRun(check.length);
		if (!totals?.work) return planLine(totals);
		return [WORKFLOW_VIEW.jobs(totals.work), seconds === null ? '' : roughly(seconds)].filter(Boolean).join(' · ');
	});
	const ready = $derived(Boolean(totals?.work) && !check.length && !flow.preview?.error);

	// The last run that ended, as the list of the runs says it, and what changed in the
	// workflow since: the run of `lastRun`, whose copy of the workflow the page holds.
	// A run that goes on is not the last run: the plan says it.
	const newest = $derived(history.runs.find((one) => one.state !== 'active') ?? null);
	const when = (text) => (text ? new Date(text).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' }) : '');
	const since = $derived(
		lastRun.run?.workflow && flow.draft ? diff(lastRun.run.workflow, $state.snapshot(flow.draft)).length : null
	);

	// An edge opens the node argument that it feeds: its step in the editor, the
	// inputs unfolded, the argument in view for a moment.
	async function openInput(step, argument) {
		select({ step }, { link: true });
		if (layout.folds?.inputs) set('folds', { ...layout.folds, inputs: false });
		await tick();
		for (let frame = 0; frame < 20; frame++) {
			const found = document.querySelector(`[data-argument="${CSS.escape(argument)}"][data-of="${CSS.escape(step)}"]`);
			if (found) {
				found.scrollIntoView({ block: 'center', behavior: 'smooth' });
				found.animate([{ background: 'var(--accent-soft)' }, { background: 'transparent' }], { duration: 1400 });
				return;
			}
			await new Promise((done) => requestAnimationFrame(done));
		}
	}
</script>

<div class="view" data-testid="workflow-view">
	<div class="head">
		<h2 class="text-title-xl" tabindex="-1" bind:this={heading}>{OUTLINE.title}</h2>
		<span class="muted">{FOOT.steps(flow.draft.steps.length)}</span>
	</div>

	<section class="facts" aria-label={WORKFLOW_VIEW.facts} data-testid="workflow-facts">
		<div class="fact" data-fact="next">
			<span class="label">{RUNS.nextRun}</span>
			<span class="value"
				><span
					class:runs={ready}
					class:stale={flow.stale}
					data-testid="fact-next"
					data-jobs={totals?.work ?? null}
					data-seconds={seconds === null ? null : Math.round(seconds)}>{next}</span
				></span
			>
		</div>
		<div class="fact" data-fact="exist">
			<span class="label">{STATES.exists.label}</span>
			<span class="value"
				>{#if totals}<StateChip state="exists" quiet data-testid="fact-exist" data-count={totals.exist}
						>{WORKFLOW_VIEW.jobs(totals.exist)}</StateChip
					>{:else}…{/if}</span
			>
		</div>
		<div class="fact" data-fact="last">
			<span class="label">{WORKFLOW_VIEW.lastRun}</span>
			<span class="value lines">
				{#if newest}
					<span class="nowrap"
						><LinkButton data-testid="fact-last" data-run={newest.run} onclick={() => openRun(newest.run, { link: true })}
							>{RUNS.run(newest.number)}</LinkButton
						>
						· <span class="state {newest.error ? 'refuse' : TONE[newest.state]}" data-state={runStateOf(newest)}>{runStateLabel(newest)}</span></span
					>
					<span class="muted nowrap">{when(newest.ended ?? newest.started)}</span>
				{:else}
					<span class="muted">{RUNS.noRun}</span>
				{/if}
			</span>
		</div>
		{#if lastRun.run && since !== null}
			<div class="fact" data-fact="since">
				<span class="label">{WORKFLOW_VIEW.since(lastRun.run.number)}</span>
				<span class="value">
					{#if since}
						<LinkButton
							title={WORKFLOW_VIEW.sinceTitle}
							data-testid="fact-since"
							data-count={since}
							onclick={() => select(showChanges(runVersion(lastRun.run.run)), { link: true })}>{WORKFLOW_VIEW.changes(since)}</LinkButton
						>
					{:else}
						<span class="muted" data-testid="fact-since" data-count="0">{VERSIONS.same}</span>
					{/if}
				</span>
			</div>
		{/if}
	</section>

	{#each agentWrites.removed as one (one.id)}
		{@const words = removedWords(one)}
		{#if words}
			<AgentChanged
				name={one.author}
				time={one.time}
				text={words.text}
				title={words.title}
				kind="removed"
				side={one.side}
				seen={() => seenRemoved(one.id)}
				away={() => heading?.focus()}
			/>
		{/if}
	{/each}
	{#if agentWrites.last}
		<AgentChanged name={agentWrites.last.author} text={AGENT_CHANGED.workflow(clock(agentWrites.last.time))} kind="workflow" seen={seenLast} away={() => heading?.focus()} />
	{/if}

	<section class="box canvas" data-testid="workflow-graph">
		<Dag
			workflow={flow.draft}
			progress={runProgress(history.runs, history.run)}
			direction="right"
			onselect={(id) => select({ step: id })}
			onopen={openInput}
		/>
	</section>

	<section class="box plan">
		<div class="plan-head">
			<h3>{WORKFLOW_VIEW.plan}</h3>
			<span class="grow"></span>
			{#if ready}
				<span class="muted"
					>{WORKFLOW_VIEW.jobs(totals.work)}{#if seconds !== null}{' · '}{WORKFLOW_VIEW.about(roughly(seconds))}{/if}</span
				>
			{/if}
		</div>
		<div class="plan-body">
			<PlanTab errors={false} />
		</div>
	</section>
</div>

<style>
	/* The view takes the height of the centre: the graph takes what the plan leaves,
	   and the plan scrolls in its box when it is longer than the room under the graph. */
	.view {
		flex: 1;
		display: flex;
		flex-direction: column;
		gap: 14px;
		min-width: 0;
		min-height: 0;
	}
	.head {
		display: flex;
		align-items: baseline;
		gap: 12px;
	}
	.head h2 {
		font-weight: var(--weight-title);
		letter-spacing: -0.02em;
	}
	/* The strip of facts: a label in small capitals over a value. The line between two
	   is the strip under them, through a gap: it holds when the facts wrap. */
	.facts {
		flex: none;
		display: flex;
		flex-wrap: wrap;
		gap: 1px;
		overflow: hidden;
		border: 1px solid var(--line);
		border-radius: var(--radius);
		background: var(--line);
	}
	.fact {
		flex: 1 1 150px;
		display: flex;
		flex-direction: column;
		gap: 3px;
		padding: 10px 14px;
		background: var(--card);
		font-variant-numeric: tabular-nums;
	}
	/* The last run on one line, and its date under it. */
	.lines {
		display: flex;
		flex-direction: column;
	}
	.label {
		font-size: var(--text-xs);
		font-weight: var(--weight-bold);
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: var(--muted);
	}
	.value :global(.state-chip) {
		font-size: var(--text-md);
	}
	/* Runs next: the petrol fill, with white words (board U2-B). */
	.runs {
		padding: 1px 7px;
		border: 1px solid var(--accent);
		border-radius: 4px;
		background: var(--accent);
		color: var(--card);
		font-weight: var(--weight-bold);
		white-space: nowrap;
	}
	.stale {
		opacity: 0.6;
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
	.state.refuse {
		color: var(--refuse);
	}
	.box {
		border: 1px solid var(--line);
		border-radius: var(--radius);
		background: var(--card);
	}
	/* The graph on a grid of dots, in the middle; it scrolls in its window when it is
	   larger. Its floor holds the graph of a usual workflow, with its legend. */
	.canvas {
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
	.plan {
		flex: 0 100 auto;
		min-height: 100px;
		display: flex;
		flex-direction: column;
	}
	.plan-head {
		flex: none;
		display: flex;
		align-items: center;
		gap: 10px;
		height: 36px;
		padding: 0 14px;
		border-bottom: 1px solid var(--line);
	}
	.plan-head h3 {
		font-weight: var(--weight-title);
	}
	.plan-body {
		min-height: 0;
		overflow: auto;
		padding: 8px 14px 12px;
	}
</style>
