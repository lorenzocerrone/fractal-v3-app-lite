<script>
	// The example output of a step (boards M and T2): the small picture of one output
	// of the step that exists, with the run that made it and the values that it used
	// where the draft has others, another one to choose, and the viewer. It shows what
	// exists: the page does not guess the result of a value that was not run yet.
	import Preview, { hasPreview } from '../preview/Preview.svelte';
	import LinkButton from '../run/LinkButton.svelte';
	import { data } from '../stores/data.svelte.js';
	import { page } from '../stores/page.svelte.js';
	import { nodeKey } from '../stores/query.js';
	import { history } from '../stores/runs.svelte.js';
	import { select } from '../stores/selection.svelte.js';
	import { flow } from '../stores/workflow.svelte.js';
	import { WINDOW, FEATURES, canView, inWindow, viewAddress, viewTarget } from '../viewer/window.js';
	import { NODE_VIEW, PARAMS, RUNS, STEP_RUNS } from '../words.js';
	import { valueText } from '../params/notes.js';
	import { outputsOf, firstExample } from './stepRuns.js';

	// `step`: the step of the draft. `outputs`: the names of the outputs of its task.
	// `near`: the path of the node of the example of the inputs, or null. `names`: the
	// parameters whose value differs from the one of a run, which the caption says.
	let { step, outputs = [], near = null, names = [] } = $props();

	const found = $derived(outputsOf(data.nodes, step.id, flow.preview?.new, outputs, nodeKey, hasPreview));
	let chosen = $state(null); // the key of the output that the person chose
	const node = $derived(found.find((one) => nodeKey(one) === chosen) ?? firstExample(found, near));
	const inside = $derived(node?.parent ? data.nodes.find((one) => one.path === node.parent.path && !one.id) : null);

	// The run that made it, and the values that it used where the draft differs.
	const run = $derived(node?.job_mark ? history.runs.find((one) => one.run === node.job_mark.run) : null);
	const used = $derived(
		names
			.filter((name) => node?.provenance?.parameters && Object.hasOwn(node.provenance.parameters, name))
			.map((name) => `${name} ${valueText(node.provenance.parameters[name], PARAMS.none)}`)
	);

	const address = $derived(node && page.name ? viewAddress(page.name, viewTarget(node, inside)) : null);
	const viewable = $derived(Boolean(node && address && canView(node, inside)));

	function choose(event) {
		chosen = event.target.value || null;
		event.target.value = '';
	}
</script>

<div class="example" data-testid="example-output" data-key={node ? nodeKey(node) : null} data-count={found.length}>
	{#if !node}
		<span class="muted small">{STEP_RUNS.exampleNone}</span>
	{:else}
		{#key nodeKey(node)}
			<Preview {node} parent={inside} dataset={page.name} />
		{/key}
		<div class="line">
			<LinkButton
				class="mono"
				data-testid="example-node"
				title={STEP_RUNS.showNode}
				onclick={() => select({ node: nodeKey(node), show: 'node' }, { link: true })}
				>{node.path}{node.id ? ` · ${node.id}` : ''}</LinkButton
			>
			<span class="grow"></span>
			{#if run}
				<span class="muted" data-testid="example-run" data-run={run.run} data-number={run.number}
					>{[RUNS.run(run.number), ...used].join(' · ')}</span
				>
			{/if}
		</div>
		<div class="line">
			{#if found.length > 1}
				<select aria-label={STEP_RUNS.another(node.type)} data-testid="example-another" value="" onchange={choose}>
					<option value="" disabled>{STEP_RUNS.another(node.type)}</option>
					{#each found as one (nodeKey(one))}
						{#if nodeKey(one) !== nodeKey(node)}<option value={nodeKey(one)}>{one.path}{one.id ? ` · ${one.id}` : ''}</option>{/if}
					{/each}
				</select>
			{/if}
			<span class="grow"></span>
			{#if viewable}
				<a
					class="button"
					href={address}
					target={WINDOW}
					data-testid="example-viewer"
					title={NODE_VIEW.viewerTitle}
					onclick={(event) => inWindow(address, WINDOW, FEATURES)(event)}>{NODE_VIEW.viewer}</a
				>
			{/if}
		</div>
	{/if}
</div>

<style>
	.example {
		display: flex;
		flex-direction: column;
		gap: 8px;
		max-width: 560px;
	}
	.line {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 10px;
		min-width: 0;
	}
	.line :global(.mono) {
		font-family: var(--mono);
		font-size: var(--text-sm);
		overflow-wrap: anywhere;
	}
	select {
		max-width: 260px;
	}
</style>
