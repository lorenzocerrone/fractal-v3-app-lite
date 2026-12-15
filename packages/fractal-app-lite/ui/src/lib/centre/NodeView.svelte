<script module>
	// Whether the view is built: the centre shows it for `show=node`
	// (`centre/views.js`).
	export const filled = true;
</script>

<script>
	// A node in the centre (boards H, L, T5 and T6): the record of the node of the
	// selection, with its preview. A click on a node of the tree puts it here. The node
	// is a node record, or a node that the next run creates.
	import { data } from '../stores/data.svelte.js';
	import { nodeKey } from '../stores/query.js';
	import { selection } from '../stores/selection.svelte.js';
	import { flow } from '../stores/workflow.svelte.js';
	import { lensOf, ghostOf } from '../workspace/lens.js';
	import NodeDetail from '../workspace/NodeDetail.svelte';
	import { NodeIcon } from '../ui/index.js';
	import { DATASET, NODE_VIEW } from '../words.js';

	const key = $derived(selection.node);
	const keys = $derived(new Set(data.nodes.map(nodeKey)));
	const node = $derived.by(() => {
		if (!key) return null;
		const there = data.nodes.find((one) => nodeKey(one) === key);
		if (there) return there;
		const coming = (flow.preview?.new || []).find((one) => nodeKey(one) === key);
		return coming ? ghostOf(coming) : null;
	});
	// What the next run does to each node: the marks of the lens "next", whatever the
	// lens of the dataset pane.
	const marks = $derived(lensOf({ kind: 'next' }, { answer: flow.preview, nodes: data.nodes }).marks);
</script>

<div class="view" data-testid="node-view">
	{#if node}
		{#key key}
			<NodeDetail {node} {marks} has={(one) => keys.has(one)} />
		{/key}
	{:else if key && data.nodes.length}
		<p class="empty">{DATASET.missing}: {key.replace(/\|$/, '').replace('|', ' · ')}</p>
	{:else if !key}
		<div class="empty pick">
			<NodeIcon type="other" size={18} />
			<span>{NODE_VIEW.noNode}</span>
		</div>
	{/if}
</div>

<style>
	.view {
		min-width: 0;
	}
	.empty {
		margin: 0;
		padding: 24px 16px;
		text-align: center;
		color: var(--muted);
	}
	.empty.pick {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 6px;
	}
</style>
