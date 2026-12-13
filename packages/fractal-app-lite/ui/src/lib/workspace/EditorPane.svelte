<script>
	// The centre of the workspace: what the selection shows (`show`), one thing at a
	// time. The editor of the scan or of the step that the outline selects, with no
	// `show` and for a kind whose view is not built yet (`centre/views.js`). What
	// belongs to the whole workflow is above the step editor and the workflow view.
	import { inCentre } from '../stores/selection.svelte.js';
	import { flow } from '../stores/workflow.svelte.js';
	import { VIEWS } from '../centre/views.js';
	import WorkflowBar from './WorkflowBar.svelte';
	import StepEditor from './StepEditor.svelte';
	import ScanEditor from './ScanEditor.svelte';

	let { selected } = $props(); // the id of the scan or of the step in the editor

	const kind = $derived(inCentre(selected).kind);
	// A view with a graph takes the room of the centre, and the centre does not
	// scroll: what is under the graph scrolls in its own box. In a window too low for
	// the floor of the graph and of that box, the centre scrolls. A comparison takes
	// the room of the centre too, for its two viewers.
	const GRAPHS = ['workflow', 'run', 'changes', 'comparison'];
	const View = $derived(VIEWS[kind]);
	const stepIndex = $derived(flow.draft.steps.findIndex((one) => one.id === selected));
	const scanIndex = $derived(flow.draft.scans.findIndex((one) => one.id === selected));
</script>

<div class="editor" class:graph={GRAPHS.includes(kind)} data-testid="centre" data-show={kind}>
	{#if kind === 'step' || kind === 'workflow'}
		<WorkflowBar />
		{#if flow.preview?.error}
			<div class="notice">{flow.preview.error}</div>
		{/if}
	{/if}

	{#if kind !== 'step'}
		<View />
	{:else if stepIndex >= 0}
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
	.editor.graph {
		max-width: none;
		height: 100%;
		min-height: 560px;
		box-sizing: border-box;
	}
	.empty {
		padding: 24px 0;
	}
</style>
