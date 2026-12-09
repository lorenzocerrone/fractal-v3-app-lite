<script>
	// The middle of the workspace: the editor of the scan or of the step that the
	// outline selects, below what belongs to the whole workflow.
	import { layout, set } from '../stores/layout.svelte.js';
	import { flow } from '../stores/workflow.svelte.js';
	import Filters from '../Filters.svelte';
	import Sources from '../Sources.svelte';
	import WorkflowFile from '../WorkflowFile.svelte';
	import StepCard from '../StepCard.svelte';
	import ScanCard from './ScanCard.svelte';

	let { selected } = $props(); // the id of the scan or of the step in the editor

	const stepIndex = $derived(flow.draft.steps.findIndex((one) => one.id === selected));
	const scanIndex = $derived(flow.draft.scans.findIndex((one) => one.id === selected));
	const toggle = (panel) => set('panel', layout.panel === panel ? null : panel);
</script>

<div class="editor">
	<WorkflowFile>
		<button class="tab" class:on={layout.panel === 'filters'} onclick={() => toggle('filters')}
			>filters · {Object.keys(flow.draft.filters || {}).length}</button
		>
		<button class="tab" class:on={layout.panel === 'sources'} onclick={() => toggle('sources')}
			>sources · {Object.keys(flow.draft.sources || {}).length}</button
		>
	</WorkflowFile>
	{#if layout.panel === 'filters'}
		<section class="card"><Filters /></section>
	{:else if layout.panel === 'sources'}
		<section class="card"><Sources /></section>
	{/if}
	{#if flow.preview?.error}
		<div class="notice">{flow.preview.error}</div>
	{/if}

	{#if stepIndex >= 0}
		{#key selected}
			<StepCard step={flow.draft.steps[stepIndex]} index={stepIndex} />
		{/key}
	{:else if scanIndex >= 0}
		{#key selected}
			<ScanCard scan={flow.draft.scans[scanIndex]} index={scanIndex} />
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
	.tab {
		border: none;
		background: none;
		padding: 2px 8px;
		border-radius: 6px;
		color: var(--muted);
	}
	.tab.on {
		background: var(--accent-soft);
		color: var(--accent);
		font-weight: 600;
	}
	.empty {
		padding: 24px 0;
	}
</style>
