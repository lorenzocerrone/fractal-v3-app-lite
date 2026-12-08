<script>
	// The workflow of the dataset: the scans, the steps in order, and the graph.
	import { scan } from './stores/actions.js';
	import { taskOf, allTasks } from './stores/catalog.svelte.js';
	import { data } from './stores/data.svelte.js';
	import { page } from './stores/page.svelte.js';
	import { flow, defaults, uniqueId, edited } from './stores/workflow.svelte.js';
	import StepCard from './StepCard.svelte';
	import ParameterForm from './ParameterForm.svelte';
	import Dag from './Dag.svelte';

	let advanced = $state(false);
	let text = $state('');
	let textError = $state(null);

	const tasks = $derived(allTasks('tasks'));
	const scanTasks = $derived(allTasks('scan_tasks'));
	const ids = () => [...flow.draft.scans.map((one) => one.id), ...flow.draft.steps.map((one) => one.id)];
	const pretty = (name) => name.replaceAll('_', ' ').replace(/^./, (letter) => letter.toUpperCase());
	const notProbed = (id) =>
		(flow.preview?.check || []).some((reason) => reason.startsWith(`the scan ${id} has not probed`));
	const lastProbe = (id) => data.probes.find((probe) => probe.scan.id === id);

	// An entry for the primary node argument of a new step: the nearest earlier output
	// with the type that the task accepts.
	function guess(task, at) {
		const accepts = task.primary.accepts;
		const fits = (output) =>
			output.type === accepts.type && (!accepts.role || output.role === accepts.role);
		for (const step of flow.draft.steps.slice(0, at).reverse()) {
			for (const [name, output] of Object.entries(taskOf(step.task)?.outputs || {})) {
				if (fits(output)) return [{ step: step.id, output: name }];
			}
		}
		for (const one of flow.draft.scans) {
			for (const [name, output] of Object.entries(taskOf(one.task, 'scan_tasks')?.outputs || {})) {
				if (fits(output)) return [{ scan: one.id, output: name }];
			}
		}
		return [];
	}

	function addStep(at, event) {
		const entry = tasks[Number(event.target.value)];
		event.target.value = '';
		if (!entry) return;
		const id = uniqueId(entry.task.name, ids());
		flow.draft.steps.splice(at, 0, {
			id,
			name: pretty(entry.task.name),
			task: entry.ref,
			parameters: defaults(entry.task.parameters),
			primary: { from: guess(entry.task, at) }
		});
		flow.open = id;
		edited();
	}

	function addScan(event) {
		const entry = scanTasks[Number(event.target.value)];
		event.target.value = '';
		if (!entry) return;
		flow.draft.scans.push({
			id: uniqueId(entry.task.name, ids()),
			task: entry.ref,
			parameters: defaults(entry.task.parameters)
		});
		edited();
	}

	function openAdvanced() {
		text = JSON.stringify($state.snapshot(flow.draft), null, 2);
		textError = null;
		advanced = true;
	}

	function applyText() {
		try {
			const parsed = JSON.parse(text);
			parsed.scans ??= [];
			parsed.steps ??= [];
			flow.draft = parsed;
			textError = null;
			edited();
		} catch (error) {
			textError = error.message;
		}
	}
</script>

<div class="layout">
	<div class="column">
		<div class="cap">scans</div>
		{#each flow.draft.scans as one, index (one.id)}
			{@const task = taskOf(one.task, 'scan_tasks')}
			{@const probe = lastProbe(one.id)}
			<section class="card scan">
				<div class="row">
					<h3>{one.id}</h3>
					<span class="chip mono">{one.task.name}</span>
					<span class="grow"></span>
					{#if notProbed(one.id)}
						<span class="chip warn">has not probed</span>
					{:else}
						<span class="chip ok">probed</span>
					{/if}
					<button
						class="primary"
						disabled={Boolean(page.busy) || Boolean(page.working)}
						onclick={() => scan([one.id])}>{page.working === 'scan' ? 'Scanning…' : 'Scan'}</button
					>
					<button
						class="quiet danger"
						onclick={() => {
							flow.draft.scans.splice(index, 1);
							edited();
						}}>remove</button
					>
				</div>
				{#if task}
					<ParameterForm schema={task.parameters} values={one.parameters} />
				{:else}
					<div class="notice">No registered manifest has this scan task.</div>
				{/if}
				{#if probe}
					<div class="muted small">
						last probe: {probe.state}{#if probe.error}
							· <span class="mono">{probe.error.split('\n').at(-1)}</span>{/if}
						{#if probe.result}
							· {probe.result.new.length} new · {probe.result.changed.length} changed ·
							{probe.result.same} same · {probe.result.not_seen.length} not seen
						{/if}
					</div>
				{/if}
			</section>
		{/each}
		<select class="adder" onchange={addScan} disabled={!scanTasks.length}>
			<option value="">+ scan…</option>
			{#each scanTasks as entry, index}
				<option value={index}>{entry.task.name} · {entry.ref.package} {entry.ref.version}</option>
			{/each}
		</select>

		<div class="cap steps-cap">steps</div>
		{#each flow.draft.steps as step, index (step.id)}
			<select class="adder between" onchange={(event) => addStep(index, event)} disabled={!tasks.length}>
				<option value="">+</option>
				{#each tasks as entry, at}
					<option value={at}>{entry.task.name} · {entry.ref.package} {entry.ref.version}</option>
				{/each}
			</select>
			<StepCard {step} {index} />
		{/each}
		<select
			class="adder"
			onchange={(event) => addStep(flow.draft.steps.length, event)}
			disabled={!tasks.length}
		>
			<option value="">+ step…</option>
			{#each tasks as entry, at}
				<option value={at}>{entry.task.name} · {entry.ref.package} {entry.ref.version}</option>
			{/each}
		</select>
		{#if !tasks.length}
			<div class="muted small">Register a task package in the tab Tasks to add a step.</div>
		{/if}
	</div>

	<aside class="column side">
		<section class="card">
			<div class="cap">graph</div>
			<div class="dag"><Dag /></div>
		</section>
		{#if flow.preview?.error}
			<div class="notice">{flow.preview.error}</div>
		{:else if flow.preview?.check?.length}
			<section class="card">
				<div class="cap">a run request is refused</div>
				{#each flow.preview.check as reason}
					<div class="notice warn small reason">{reason}</div>
				{/each}
			</section>
		{:else if flow.preview}
			<div class="notice ok">The workflow is ready for a run.</div>
		{/if}
		<section class="card">
			<div class="row">
				<div class="cap">filters, sources and the JSON</div>
				<span class="grow"></span>
				<button class="quiet" onclick={() => (advanced ? (advanced = false) : openAdvanced())}
					>{advanced ? 'close' : 'edit'}</button
				>
			</div>
			{#if advanced}
				<textarea rows="22" bind:value={text} spellcheck="false"></textarea>
				{#if textError}<div class="notice small">{textError}</div>{/if}
				<div class="row end"><button onclick={applyText}>Apply</button></div>
			{:else}
				<div class="muted small">
					{Object.keys(flow.draft.filters || {}).length} filters ·
					{Object.keys(flow.draft.sources || {}).length} sources
				</div>
			{/if}
		</section>
	</aside>
</div>

<style>
	.layout {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 380px;
		gap: 16px;
		align-items: start;
	}
	.column {
		display: flex;
		flex-direction: column;
		gap: 6px;
		min-width: 0;
	}
	.side {
		position: sticky;
		top: 12px;
		gap: 10px;
	}
	.scan {
		display: flex;
		flex-direction: column;
		gap: 8px;
		border-left: 3px solid var(--offer);
	}
	.steps-cap {
		margin-top: 10px;
	}
	.adder {
		align-self: flex-start;
		border-style: dashed;
		color: var(--muted);
		max-width: 160px;
	}
	.adder.between {
		align-self: center;
		width: 34px;
		padding: 0 4px;
		font-size: 11px;
		opacity: 0.45;
	}
	.adder.between:hover {
		opacity: 1;
	}
	.dag {
		overflow-x: auto;
		margin-top: 6px;
	}
	.reason {
		margin-top: 4px;
	}
	.end {
		justify-content: flex-end;
		margin-top: 6px;
	}
</style>
