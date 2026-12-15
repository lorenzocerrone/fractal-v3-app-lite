<script>
	// The workflow at a glance: its scans and its steps in order, each a card in the
	// colour of its step. Each card says what the next run does for the step, and a
	// click puts the step in the editor. While a run goes on, a card of a step that
	// has jobs in it says the jobs that ended of all of them ("13 / 22"), as the graph
	// does. The title puts the whole workflow in the centre, with its graph and the
	// plan of the next run. The foot counts the steps, and the ones that run next (or
	// that run, during a run). A step that an agent changed has the mark of the agent
	// under its name, until the person says "Seen" in its editor (step A2).
	import { taskOf, allTasks } from '../stores/catalog.svelte.js';
	import { fold } from '../stores/layout.svelte.js';
	import { history } from '../stores/runs.svelte.js';
	import { select, inCentre, related } from '../stores/selection.svelte.js';
	import { flow, stepState, edited, agentMark } from '../stores/workflow.svelte.js';
	import AgentMark from '../agent/AgentMark.svelte';
	import { when } from '../versions/versions.js';
	import { newStep, newScan } from '../workflow/newStep.js';
	import { runProgress } from '../workflow/graph.js';
	import { StateChip, scanColour, stepColour, stateColours } from '../ui/index.js';
	import { STATES, STEP_COUNTS, SCAN, TEMPORARY, OUTLINE, FOOT, WORKFLOW_VIEW, GRAPH_LOOK, RUN_VIEW, AGENT_CHANGED } from '../words.js';

	// The `data-state` of a count is the key that the tests read ("jobs", "refused"),
	// and it takes the place of the chip's own: the colours of the scale go inline.
	const chipColours = (scale) => {
		const { strong, soft } = stateColours(scale);
		return `--strong: ${strong}; --soft: ${soft}`;
	};

	let { selected } = $props(); // the id of the scan or of the step in the editor

	// The row of the step in the centre, and the rows of the steps related to it (the
	// step that made the node in the centre). Classes only: the look gives them a style.
	const centre = $derived(inCentre(selected));
	const near = $derived(related(selected).steps);
	const isCentre = (id) => centre.kind === 'step' && centre.id === id;
	const workflowInCentre = $derived(centre.kind === 'workflow');
	// The step in the editor has the dark border; with the workflow in the centre, the
	// title has it and no step does.
	const isOn = (id) => selected === id && !workflowInCentre;

	// The run that goes on, by step, as the graph has it: a step with jobs in it says
	// done of total.
	const progress = $derived(runProgress(history.runs, history.run));
	const runningNow = (id) => (progress.active && progress.steps[id]?.total ? progress.steps[id] : null);

	// A step runs next when the next run has jobs of it: its card has the petrol border,
	// and the foot counts it. During a run, the steps that have jobs in it do.
	const runsNext = (id) => (progress.active ? Boolean(runningNow(id)) : (stepState(id)?.jobs || 0) > 0);
	const next = $derived(flow.draft.steps.filter((step) => runsNext(step.id)).length);

	const tasks = $derived(allTasks('tasks'));
	const scanTasks = $derived(allTasks('scan_tasks'));
	const notProbed = (id) =>
		(flow.preview?.check || []).some((reason) => reason.startsWith(`the scan ${id} has not probed`));
	// The jobs of each step that failed in the last run.
	const failed = $derived(
		Object.fromEntries((history.runs[0]?.counts || []).map((one) => [one.step, one.failed || 0]))
	);

	// A new step comes after the step in the editor, or at the end.
	function addStep(event) {
		const picked = event.target.value;
		event.target.value = '';
		if (picked === '') return;
		const steps = flow.draft.steps;
		const here = steps.findIndex((one) => one.id === selected);
		const at = here < 0 ? steps.length : here + 1;
		const step = newStep($state.snapshot(flow.draft), tasks[Number(picked)], at, taskOf);
		steps.splice(at, 0, step);
		edited();
		select({ step: step.id });
	}

	// The arrow keys go from one row to the next, and the editor follows.
	function keys(event) {
		if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
		const rows = [...event.currentTarget.querySelectorAll('[data-testid="outline-row"]')];
		const at = rows.indexOf(document.activeElement);
		const next = rows[at + (event.key === 'ArrowDown' ? 1 : -1)];
		if (at < 0 || !next) return;
		event.preventDefault();
		next.focus();
		select({ step: next.dataset.step });
	}

	function addScan(event) {
		const picked = event.target.value;
		event.target.value = '';
		if (picked === '') return;
		const scan = newScan($state.snapshot(flow.draft), scanTasks[Number(picked)]);
		flow.draft.scans.push(scan);
		edited();
		select({ step: scan.id });
	}
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="outline" data-testid="outline" onkeydown={keys}>
	<div class="row head">
		<h2>
			<button
				class="item whole"
				class:in-centre={workflowInCentre}
				aria-current={workflowInCentre ? 'true' : undefined}
				title={WORKFLOW_VIEW.open}
				data-testid="outline-workflow"
				onclick={() => select({ show: 'workflow' }, { link: true })}
			>
				<span class="band"><span class="title">{OUTLINE.title}</span></span>
				<span class="state">{FOOT.steps(flow.draft.steps.length)}</span>
			</button>
		</h2>
		<button class="quiet" title={OUTLINE.fold} aria-label={OUTLINE.fold} onclick={() => fold('outline', true)}>⟨</button>
	</div>

	<h3 class="part">{OUTLINE.scans}</h3>
	{#each flow.draft.scans as one (one.id)}
		<button
			class="item scan"
			style:--step={scanColour(one.id)}
			class:on={isOn(one.id)}
			class:in-centre={isCentre(one.id)}
			class:centre-related={near.includes(one.id)}
			aria-current={isOn(one.id) ? 'true' : undefined}
			data-testid="outline-row"
			data-step={one.id}
			onclick={() => select({ step: one.id })}
		>
			<span class="band">
				<span class="square" title={OUTLINE.scanMark}></span>
				<span class="title">{one.id}</span>
			</span>
			<span class="state">
				{#if !taskOf(one.task, 'scan_tasks')}<span class="refuse" title={OUTLINE.noTaskTitle}>{OUTLINE.noTask}</span>
				{:else if notProbed(one.id)}<span class="warn" data-state="unscanned" title={SCAN.unscanned.title}>{SCAN.unscanned.label}</span>
				{:else}<span class="ok" data-state="scanned" title={SCAN.scanned.title}>{SCAN.scanned.label}</span>{/if}
			</span>
		</button>
	{/each}
	<select class="adder" onchange={addScan} disabled={!scanTasks.length} aria-label="add a scan">
		<option value="">{OUTLINE.addScan}</option>
		{#each scanTasks as entry, index}
			<option value={index}>{entry.task.name} · {entry.ref.package} {entry.ref.version}</option>
		{/each}
	</select>

	<h3 class="part">{OUTLINE.steps}</h3>
	{#each flow.draft.steps as step, index (step.id)}
		{@const state = stepState(step.id)}
		{@const now = runningNow(step.id)}
		{@const mark = agentMark(step.id)}
		<button
			class="item"
			class:on={isOn(step.id)}
			class:in-centre={isCentre(step.id)}
			class:centre-related={near.includes(step.id)}
			class:temporary={step.temporary}
			class:next={runsNext(step.id)}
			style:--step={stepColour(index, step.id)}
			aria-current={isOn(step.id) ? 'true' : undefined}
			data-testid="outline-row"
			data-step={step.id}
			onclick={() => select({ step: step.id })}
		>
			<span class="band" class:marked={mark}>
				<span class="square"></span>
				<span class="title">{step.name || step.id}</span>
				{#if mark}
					{@const words = (mark.added ? AGENT_CHANGED.addedIt : AGENT_CHANGED.changedIt)(mark.author)}
					<span class="by" data-testid="outline-agent" data-author={mark.author} title={[words, when(mark.time)].filter(Boolean).join(' · ')}
						><AgentMark name={mark.author} />{#if mark.time}<span class="time">{' · '}{when(mark.time)}</span>{/if}</span
					>
				{/if}
			</span>
			<span class="state">
				{#if !taskOf(step.task)}
					<span class="refuse" title={OUTLINE.noTaskTitle}>{OUTLINE.noTask}</span>
				{:else if now}
					<span class="progress" data-testid="outline-progress" data-done={now.done + now.failed} data-total={now.total}
						>{GRAPH_LOOK.done(now.done + now.failed, now.total)}</span
					>
				{:else if state}
					{#each STEP_COUNTS as one (one.key)}
						{#if state[one.key]}<StateChip state={STATES[one.state].scale} quiet count={state[one.key]} title={one.title} data-state={one.state} data-count={state[one.key]} style={chipColours(STATES[one.state].scale)}
								>{one.word}</StateChip
							>{/if}
					{/each}
					{#if !STEP_COUNTS.some((one) => state[one.key])}<span data-state="none" title={STATES.none.title}>{STATES.none.label}</span>{/if}
				{:else}
					<span>…</span>
				{/if}
				{#if failed[step.id]}<StateChip state="failed" quiet count={failed[step.id]} title={STATES.failed.title} data-count={failed[step.id]}
						>{STATES.failed.word}</StateChip
					>{/if}
				{#if step.temporary}<span class="temp" data-testid="intermediate" title={TEMPORARY.title}>{TEMPORARY.label}</span>{/if}
			</span>
		</button>
	{/each}
	<select
		class="adder"
		onchange={addStep}
		disabled={!tasks.length}
		aria-label="add a step"
		title={OUTLINE.addStepTitle}
	>
		<option value="">{OUTLINE.addStep}</option>
		{#each tasks as entry, index}
			<option value={index}>{entry.task.name} · {entry.ref.package} {entry.ref.version}</option>
		{/each}
	</select>
	{#if !tasks.length}
		<div class="muted small hint"><a href="/tasks">{OUTLINE.noTasks}</a></div>
	{/if}
	<div class="foot" data-testid="outline-foot">
		<span class="grow">{FOOT.steps(flow.draft.steps.length)}</span>
		<span class="next-mark" aria-hidden="true"></span>
		{#if progress.active}
			<span title={RUN_VIEW.runningTitle} data-testid="outline-foot-running" data-count={next}>{RUN_VIEW.running} · {next}</span>
		{:else}
			<span title={FOOT.runsNextTitle} data-count={next}>{FOOT.runsNext} · {next}</span>
		{/if}
	</div>
</div>

<style>
	.outline {
		display: flex;
		flex-direction: column;
		gap: 6px;
		padding: 12px 12px 0;
		min-height: 100%;
	}
	.head {
		flex-wrap: nowrap;
		padding: 0 0 2px;
	}
	/* The title is a card of its own, on the band of the page: it puts the workflow
	   in the centre. */
	.head h2 {
		flex: 1;
		min-width: 0;
		font-size: var(--text-md);
	}
	.whole .band {
		background: var(--band);
		border-right-color: var(--line);
	}
	.whole .title {
		font-size: var(--text-md);
		font-weight: var(--weight-title);
	}
	.part {
		padding: 8px 2px 0;
		font-size: var(--text-xs);
		font-weight: var(--weight-bold);
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: var(--muted);
	}
	/* A step is a card: its square and its name on a band in its colour (the colour
	   at --step-band on white, its line at --step-line), and at the right what the next run does. */
	.item {
		--step: var(--offer);
		--fill: var(--card);
		display: flex;
		align-items: stretch;
		width: 100%;
		min-height: 36px;
		padding: 0;
		text-align: left;
		border: 1px solid var(--edge);
		border-radius: var(--radius);
		background: var(--fill);
		overflow: hidden;
	}
	.item:hover:not(:disabled):not(.next):not(.on):not(.in-centre) {
		border-color: var(--muted);
	}
	.band {
		flex: 1;
		min-width: 0;
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 0 8px 0 10px;
		background: color-mix(in srgb, var(--step) var(--step-band), var(--fill));
		border-right: 1px solid color-mix(in srgb, var(--step) var(--step-line), var(--fill));
	}
	/* The mark of an agent, on a line of its own under the name. */
	.band.marked {
		flex-wrap: wrap;
		row-gap: 1px;
		padding-top: 3px;
		padding-bottom: 3px;
	}
	.band.marked .title {
		flex-basis: 0;
	}
	.by {
		flex-basis: 100%;
		min-width: 0;
		display: flex;
		padding-left: 17px;
		font-size: var(--text-xs);
	}
	/* A long name is cut with an ellipsis, and whole in the title; the time stays. */
	.by :global(.agent-mark) {
		display: block;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.by :global(.agent-mark .diamond) {
		display: inline-block;
		margin: 0 5px 1px 1px;
	}
	.by .time {
		flex: none;
		white-space: pre;
		color: var(--agent);
		font-weight: var(--weight-bold);
	}
	.square {
		flex: none;
		width: 9px;
		height: 9px;
		border-radius: 2px;
		background: var(--step);
	}
	/* An intermediate step: the square is hollow and dashed. */
	.item.temporary .square {
		background: none;
		border: 1.5px dashed var(--step);
	}
	.title {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-size: var(--text-md);
	}
	.state {
		flex: none;
		min-width: 82px;
		max-width: 55%;
		display: flex;
		flex-direction: column;
		align-items: flex-end;
		justify-content: center;
		padding: 3px 10px 3px 8px;
		font-size: var(--text-sm);
		font-variant-numeric: tabular-nums;
		color: var(--muted);
		background: var(--fill);
	}
	.state :global(.state-chip) {
		font-size: var(--text-sm);
	}
	.state .ok {
		color: var(--state-exists);
	}
	.state .warn {
		color: var(--state-blocked);
	}
	.state .refuse {
		color: var(--state-failed);
	}
	.item .state :global(.state-chip[data-state='refused']) {
		--text: var(--state-failed);
	}
	.state .temp {
		color: var(--temp);
		font-size: var(--text-xs);
	}
	/* Runs next: the petrol border, and the petrol fill on the state with white words
	   (board U2-B). */
	.item.next {
		border: 1.5px solid var(--accent);
	}
	.item.next .state {
		background: var(--accent);
		color: var(--card);
	}
	.item.next .state .progress {
		color: var(--card);
		font-weight: var(--weight-bold);
	}
	/* Every word and dot of the state is white on the petrol: the grey, the green and
	   the red of a chip cannot be read on it. The word says the state. */
	.item.next .state :global(.state-chip) {
		--text: var(--card);
		--strong: var(--card);
	}
	.item.next .state .temp {
		color: var(--card);
	}
	.item.next .state :global([data-state='torun']) {
		--text: var(--card);
		font-weight: var(--weight-bold);
	}
	.item.next .state :global([data-state='torun'] .dot) {
		display: none;
	}
	/* Selected, and in the centre: the dark border. Related to the centre: the fill. */
	.item.on,
	.item.in-centre {
		border: 1.5px solid var(--ink);
	}
	.item.on .title,
	.item.in-centre .title,
	.item.next .title {
		font-weight: var(--weight-bold);
	}
	.item.centre-related {
		--fill: var(--centre);
	}
	.adder {
		width: 100%;
		height: 34px;
		border: 1px dashed var(--edge);
		border-radius: var(--radius);
		background: var(--card);
		color: var(--muted);
		text-align: center;
		text-align-last: center;
	}
	.adder:hover:not(:disabled) {
		border-color: var(--muted);
		color: var(--ink);
	}
	.hint {
		padding: 6px 4px;
	}
	/* The foot: the count of the steps, and the mark of the steps that run next. */
	.foot {
		position: sticky;
		bottom: 0;
		margin: auto -12px 0;
		display: flex;
		align-items: center;
		gap: 8px;
		height: 30px;
		padding: 0 14px;
		font-size: var(--text-sm);
		color: var(--muted);
		background: var(--card);
	}
	.next-mark {
		flex: none;
		width: 12px;
		height: 9px;
		border-radius: 2px;
		background: var(--accent);
		border: 1.5px solid var(--accent);
	}
</style>
