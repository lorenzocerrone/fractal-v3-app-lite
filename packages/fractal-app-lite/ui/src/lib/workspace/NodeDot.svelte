<script>
	// The mark of a node, in the tree and in the record of the node: the icon of its
	// type (`lib/ui/NodeIcon`), the same as in the graph and the editor, in the colour
	// of the step that made it (`colour`), half mixed with the grey of a scan, or the
	// grey alone. The tree holds many nodes of one step: in the full colour, the step
	// that made most of them filled the pane (the user, 2026-12-14). `full`: the full
	// colour, for the tree when the user asks for the colours of the steps (board U1-C).
	// A node whose data a clear removed is faint, a node that does not exist yet is dashed.
	import { NodeIcon } from '../ui/index.js';

	let { type, hollow = false, dashed = false, colour = undefined, full = false } = $props();

	const quiet = $derived(!colour ? undefined : full ? colour : `color-mix(in oklab, ${colour} 50%, var(--offer))`);
</script>

<span class="dot {type}" class:hollow><NodeIcon {type} ghost={dashed} colour={quiet} /></span>

<style>
	.dot {
		display: inline-flex;
		flex: none;
	}
	.dot.hollow {
		opacity: 0.45;
	}
</style>
