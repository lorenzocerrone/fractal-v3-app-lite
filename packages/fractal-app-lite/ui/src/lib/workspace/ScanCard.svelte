<script>
	// One scan of the workflow: its task, its parameters, and its last probe.
	import { scan as startScan } from '../stores/actions.js';
	import { taskOf } from '../stores/catalog.svelte.js';
	import { data } from '../stores/data.svelte.js';
	import { page } from '../stores/page.svelte.js';
	import { select } from '../stores/selection.svelte.js';
	import { flow, edited } from '../stores/workflow.svelte.js';
	import RenameId from '../RenameId.svelte';
	import ParameterForm from '../ParameterForm.svelte';

	let { scan, index } = $props();

	const task = $derived(taskOf(scan.task, 'scan_tasks'));
	const probe = $derived(data.probes.find((one) => one.scan.id === scan.id));
	const notProbed = $derived(
		(flow.preview?.check || []).some((reason) => reason.startsWith(`the scan ${scan.id} has not probed`))
	);

	function remove() {
		flow.draft.scans.splice(index, 1);
		edited();
		select({ step: null }, { replace: true });
	}
</script>

<section class="scan" data-testid="scan-editor">
	<div class="row head">
		<h3>{scan.id}</h3>
		<span class="chip offer">scan</span>
		<span class="chip mono">{scan.task.name}</span>
		<span class="grow"></span>
		{#if notProbed}
			<span class="chip warn">has not probed</span>
		{:else}
			<span class="chip ok">probed</span>
		{/if}
		<button class="primary" disabled={Boolean(page.busy) || Boolean(page.working)} onclick={() => startScan([scan.id])}
			>{page.working === 'scan' ? 'Scanning…' : 'Scan'}</button
		>
	</div>
	<div class="row meta">
		<RenameId kind="scan" id={scan.id} onrenamed={(id) => select({ step: id }, { replace: true })} />
		<span class="muted small">{scan.task.package} {scan.task.version}</span>
		<span class="grow"></span>
		<button class="quiet danger" onclick={remove}>remove</button>
	</div>
	{#if task}
		{#if task.description}<p class="muted small about">{task.description}</p>{/if}
		<div class="cap">parameters</div>
		<ParameterForm schema={task.parameters} values={scan.parameters} />
	{:else}
		<div class="notice">No registered manifest has this scan task.</div>
	{/if}
	{#if probe}
		<div class="cap">the last probe</div>
		<div class="muted small">
			{probe.state}{#if probe.error}
				· <span class="mono">{probe.error.split('\n').at(-1)}</span>{/if}
			{#if probe.result}
				· {probe.result.new.length} new · {probe.result.changed.length} changed ·
				{probe.result.same} same · {probe.result.not_seen.length} not seen
			{/if}
		</div>
	{/if}
</section>

<style>
	.scan {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	.meta {
		gap: 12px;
	}
	.about {
		margin: 0;
	}
</style>
