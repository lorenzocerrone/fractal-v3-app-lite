<script>
	// The middle of the workspace: the editor of the scan or of the step that the
	// outline selects, below what belongs to the whole workflow.
	import { flow } from '../stores/workflow.svelte.js';
	import WorkflowBar from './WorkflowBar.svelte';
	import StepEditor from './StepEditor.svelte';
	import ScanEditor from './ScanEditor.svelte';

	let { selected } = $props(); // the id of the scan or of the step in the editor

	const stepIndex = $derived(flow.draft.steps.findIndex((one) => one.id === selected));
	const scanIndex = $derived(flow.draft.scans.findIndex((one) => one.id === selected));
</script>

<div class="editor">
	<WorkflowBar />
	{#if flow.preview?.error}
		<div class="notice">{flow.preview.error}</div>
	{/if}

	{#if stepIndex >= 0}
		{#key selected}
			<StepEditor step={flow.draft.steps[stepIndex]} index={stepIndex} />
		{/key}
	{:else if scanIndex >= 0}
		{#key selected}
			<ScanEditor scan={flow.draft.scans[scanIndex]} index={scanIndex} />
		{/key}
	{:else}
		<div class="muted empty">
			The workflow has no step yet. Add a scan, and then a step, in the outline on the left.
		</div>
	{/if}
</div>

<style>
	.editor {
		display: flex;
		flex-direction: column;
		gap: 10px;
		padding: 10px 16px 24px;
		max-width: 920px;
	}
	.empty {
		padding: 24px 0;
	}
</style>
