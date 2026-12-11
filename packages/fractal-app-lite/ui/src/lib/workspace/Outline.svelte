<script>
	// The workflow at a glance: its scans and its steps in order. Each row says what
	// the next run does for the step, and a click puts the step in the editor.
	import { taskOf, allTasks } from '../stores/catalog.svelte.js';
	import { layout, set, fold } from '../stores/layout.svelte.js';
	import { history } from '../stores/runs.svelte.js';
	import { select } from '../stores/selection.svelte.js';
	import { flow, stepState, edited } from '../stores/workflow.svelte.js';
	import { newStep, newScan } from '../workflow/newStep.js';
	import { tick } from 'svelte';
	import Dag from '../Dag.svelte';
	import { STATES, STEP_COUNTS, SCAN, TEMPORARY } from '../words.js';

	let { selected } = $props(); // the id of the scan or of the step in the editor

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
		<span class="cap">workflow</span>
		<span class="grow"></span>
		<div class="switch" role="group" aria-label="the outline as a list or as a graph">
			<button class:on={layout.outlineView === 'list'} onclick={() => set('outlineView', 'list')}>list</button>
			<button class:on={layout.outlineView === 'graph'} onclick={() => set('outlineView', 'graph')}>graph</button>
		</div>
		<button class="quiet" title="fold the outline of the workflow" onclick={() => fold('outline', true)}>⟨</button>
	</div>

	{#if layout.outlineView === 'graph'}
		<div class="graph"><Dag {selected} onselect={(id) => select({ step: id })} onopen={openInput} /></div>
	{:else}
		<div class="cap part">scans</div>
		{#each flow.draft.scans as one (one.id)}
			<button
				class="item"
				class:on={selected === one.id}
				aria-current={selected === one.id ? 'true' : undefined}
				data-testid="outline-row"
				data-step={one.id}
				onclick={() => select({ step: one.id })}
			>
				<span class="mark scan" title="a scan">⟳</span>
				<span class="text">
					<span class="title">{one.id}</span>
					<span class="state">
						{#if !taskOf(one.task, 'scan_tasks')}<span class="refuse">no such task</span>
						{:else if notProbed(one.id)}<span class={SCAN.unscanned.tone} data-state="unscanned" title={SCAN.unscanned.title}>{SCAN.unscanned.label}</span>
						{:else}<span class={SCAN.scanned.tone} data-state="scanned" title={SCAN.scanned.title}>{SCAN.scanned.label}</span>{/if}
					</span>
				</span>
			</button>
		{/each}
		<select class="adder" onchange={addScan} disabled={!scanTasks.length} aria-label="add a scan">
			<option value="">+ scan…</option>
			{#each scanTasks as entry, index}
				<option value={index}>{entry.task.name} · {entry.ref.package} {entry.ref.version}</option>
			{/each}
		</select>

		<div class="cap part">steps</div>
		{#each flow.draft.steps as step, index (step.id)}
			{@const state = stepState(step.id)}
			<button
				class="item"
				class:on={selected === step.id}
				class:temporary={step.temporary}
				aria-current={selected === step.id ? 'true' : undefined}
				data-testid="outline-row"
				data-step={step.id}
				onclick={() => select({ step: step.id })}
			>
				<span class="mark">{index + 1}</span>
				<span class="text">
					<span class="title">{step.name || step.id}</span>
					<span class="state">
						{#if !taskOf(step.task)}
							<span class="refuse">no such task</span>
						{:else if state}
							{#each STEP_COUNTS as one (one.key)}
								{#if state[one.key]}<span class={STATES[one.state].tone} data-state={one.state} data-count={state[one.key]} title={one.title}
										>{state[one.key]} {one.word}</span
									>{/if}
							{/each}
							{#if !STEP_COUNTS.some((one) => state[one.key])}<span data-state="none" title={STATES.none.title}>{STATES.none.label}</span>{/if}
						{:else}
							<span>…</span>
						{/if}
						{#if failed[step.id]}<span class={STATES.failed.tone} data-state="failed" data-count={failed[step.id]} title={STATES.failed.title}
								>{failed[step.id]} {STATES.failed.word}</span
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
			title="The new step comes after the step in the editor"
		>
			<option value="">+ step…</option>
			{#each tasks as entry, index}
				<option value={index}>{entry.task.name} · {entry.ref.package} {entry.ref.version}</option>
			{/each}
		</select>
		{#if !tasks.length}
			<div class="muted small hint">Register a task package in <a href="/tasks">Tasks</a> to add a step.</div>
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
	.part {
		padding: 8px 4px 2px;
	}
	.switch {
		display: flex;
		border: 1px solid var(--line);
		border-radius: 6px;
		overflow: hidden;
	}
	.switch button {
		border: none;
		border-radius: 0;
		padding: 0 8px;
		font-size: 11px;
		color: var(--muted);
	}
	.switch button.on {
		background: var(--accent-soft);
		color: var(--accent);
		font-weight: 600;
	}
	/* The box of the switch cuts what is outside it: the ring is inside the button. */
	.switch button:focus-visible {
		outline-offset: -2px;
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
	.mark {
		flex: none;
		width: 20px;
		height: 20px;
		border-radius: 50%;
		background: var(--page);
		border: 1px solid var(--line);
		color: var(--muted);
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
		background: var(--accent);
		border-color: var(--accent);
		color: #fff;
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
	.state .accent {
		color: var(--accent);
	}
	.state .ok {
		color: var(--ok);
	}
	.state .warn {
		color: var(--warn);
	}
	.state .refuse {
		color: var(--refuse);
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
