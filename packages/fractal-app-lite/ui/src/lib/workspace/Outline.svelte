<script>
	// The workflow at a glance: its scans and its steps in order. Each row says what
	// the next run does for the step, and a click puts the step in the editor.
	import { taskOf, allTasks } from '../stores/catalog.svelte.js';
	import { layout, set, fold } from '../stores/layout.svelte.js';
	import { history } from '../stores/runs.svelte.js';
	import { select, inCentre, related } from '../stores/selection.svelte.js';
	import { flow, stepState, edited } from '../stores/workflow.svelte.js';
	import { newStep, newScan } from '../workflow/newStep.js';
	import { tick } from 'svelte';
	import Dag from '../Dag.svelte';
	import { Segmented, StateChip, stepColour, stateColours } from '../ui/index.js';
	import { STATES, STEP_COUNTS, SCAN, TEMPORARY, OUTLINE } from '../words.js';

	// The `data-state` of a count is the key that the tests read ("jobs", "refused"),
	// and it takes the place of the chip's own: the colours of the scale go inline.
	const chipColours = (scale) => {
		const { strong, soft } = stateColours(scale);
		return `--strong: ${strong}; --soft: ${soft}`;
	};

	const VIEWS = Object.entries(OUTLINE.views).map(([value, one]) => ({ value, ...one }));

	let { selected } = $props(); // the id of the scan or of the step in the editor

	// The row of the step in the centre, and the rows of the steps related to it (the
	// step that made the node in the centre). Classes only: the look gives them a style.
	const centre = $derived(inCentre(selected));
	const near = $derived(related(selected).steps);
	const isCentre = (id) => centre.kind === 'step' && centre.id === id;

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

	// An edge of the graph opens the node argument that it feeds: its step in the
	// editor, the inputs unfolded, the argument in view for a moment.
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
		<h2>{OUTLINE.title}</h2>
		<span class="grow"></span>
		<Segmented
			options={VIEWS}
			value={layout.outlineView === 'graph' ? 'graph' : 'list'}
			onchange={(value) => set('outlineView', value)}
			label={OUTLINE.viewsLabel}
			size="sm"
			data-testid="outline-view"
		/>
		<button class="quiet" title={OUTLINE.fold} aria-label={OUTLINE.fold} onclick={() => fold('outline', true)}>⟨</button>
	</div>

	{#if layout.outlineView === 'graph'}
		<div class="graph"><Dag {selected} onselect={(id) => select({ step: id })} onopen={openInput} /></div>
	{:else}
		<h3 class="part">{OUTLINE.scans}</h3>
		{#each flow.draft.scans as one (one.id)}
			<button
				class="item"
				class:on={selected === one.id}
				class:in-centre={isCentre(one.id)}
				class:centre-related={near.includes(one.id)}
				aria-current={selected === one.id ? 'true' : undefined}
				data-testid="outline-row"
				data-step={one.id}
				onclick={() => select({ step: one.id })}
			>
				<span class="mark scan" title={OUTLINE.scanMark}>⟳</span>
				<span class="text">
					<span class="title">{one.id}</span>
					<span class="state">
						{#if !taskOf(one.task, 'scan_tasks')}<span class="refuse" title={OUTLINE.noTaskTitle}>{OUTLINE.noTask}</span>
						{:else if notProbed(one.id)}<span class="warn" data-state="unscanned" title={SCAN.unscanned.title}>{SCAN.unscanned.label}</span>
						{:else}<span class="ok" data-state="scanned" title={SCAN.scanned.title}>{SCAN.scanned.label}</span>{/if}
					</span>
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
			<button
				class="item"
				class:on={selected === step.id}
				class:in-centre={isCentre(step.id)}
				class:centre-related={near.includes(step.id)}
				class:temporary={step.temporary}
				aria-current={selected === step.id ? 'true' : undefined}
				data-testid="outline-row"
				data-step={step.id}
				onclick={() => select({ step: step.id })}
			>
				<span class="mark" style:--step={stepColour(index)}>{index + 1}</span>
				<span class="text">
					<span class="title">{step.name || step.id}</span>
					<span class="state">
						{#if !taskOf(step.task)}
							<span class="refuse" title={OUTLINE.noTaskTitle}>{OUTLINE.noTask}</span>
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
	{/if}
</div>

<style>
	.outline {
		display: flex;
		flex-direction: column;
		gap: 2px;
		padding: 8px;
		min-height: 100%;
	}
	.head {
		padding: 0 4px 4px;
	}
	.head h2 {
		font-size: var(--text-lg);
	}
	.part {
		padding: 8px 4px 2px;
		font-size: var(--text-sm);
		font-weight: var(--weight-medium);
		color: var(--ink-2);
	}
	.item {
		display: flex;
		align-items: flex-start;
		gap: 8px;
		width: 100%;
		text-align: left;
		border: 1px solid transparent;
		background: none;
		border-radius: 6px;
		padding: 5px 6px;
	}
	.item:hover:not(.on) {
		background: var(--page);
		border-color: transparent;
	}
	.item.on {
		background: var(--accent-soft);
		border-color: var(--accent);
	}
	/* The number of a step, in the colour of the step: the same as its chip in the
	   dataset. */
	.mark {
		--step: var(--muted);
		flex: none;
		width: 20px;
		height: 20px;
		border-radius: 50%;
		background: var(--page);
		border: 1.5px solid var(--step);
		color: var(--step);
		font-weight: var(--weight-bold);
		font-size: 11px;
		display: flex;
		align-items: center;
		justify-content: center;
	}
	.mark.scan {
		background: var(--offer-soft);
		border-color: transparent;
		color: var(--offer);
	}
	.item.on .mark:not(.scan) {
		background: var(--step);
		border-color: var(--step);
		color: var(--card);
	}
	.item.temporary .mark {
		border-style: dashed;
		border-color: var(--temp);
	}
	.text {
		display: flex;
		flex-direction: column;
		min-width: 0;
	}
	.title {
		font-weight: 600;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.state {
		display: flex;
		flex-wrap: wrap;
		gap: 0 8px;
		font-size: 11px;
		color: var(--muted);
	}
	.state .ok {
		color: var(--state-exists);
	}
	.state .warn {
		color: var(--state-rerun);
	}
	.state .refuse {
		color: var(--state-failed);
	}
	.state .temp {
		color: var(--temp);
	}
	.adder {
		align-self: flex-start;
		border-style: dashed;
		color: var(--muted);
		max-width: 150px;
		margin: 2px 0 0 4px;
	}
	.graph {
		overflow: auto;
		padding-top: 6px;
	}
	.hint {
		padding: 6px 4px;
	}
</style>
