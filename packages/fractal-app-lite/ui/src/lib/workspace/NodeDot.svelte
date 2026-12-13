<script>
	// The mark of a node, in the tree and in the record of the node: the icon of its
	// type (`lib/ui/NodeIcon`), the same as in the graph and the editor, in the colour
	// of the step that made it (`colour`), or the grey of a scan. A node whose data a
	// clear removed is faint, a node that does not exist yet is dashed.
	import { NodeIcon } from '../ui/index.js';

	let { type, hollow = false, dashed = false, colour = undefined } = $props();
</script>

<span class="dot {type}" class:hollow><NodeIcon {type} ghost={dashed} {colour} /></span>

<style>
	.dot {
		display: inline-flex;
		flex: none;
	}
	.dot.hollow {
		opacity: 0.45;
	}
</style>
