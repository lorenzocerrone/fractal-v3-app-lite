<script>
	// The mark of a node in the tree: the icon of its type (`lib/ui/NodeIcon`), the same
	// as in the graph and the editor, in the grey of a scan. `full`, when the user asks
	// for the colours of the steps: the icon is white on a square of the full colour of
	// the step that made the node (`colour`). Without it every icon is the same grey,
	// also the one of a node that a step made (the user, 2026-12-15); before, it had the
	// colour of its step, half mixed with the grey.
	// A node whose data a clear removed is faint, a node that does not exist yet is dashed.
	import { NodeIcon } from '../ui/index.js';

	let { type, hollow = false, dashed = false, colour = undefined, full = false } = $props();

	const square = $derived(Boolean(full && colour));
	const quiet = $derived(square ? 'var(--card)' : undefined);
</script>

<span class="dot {type}" class:hollow class:square style:background={square ? colour : null}><NodeIcon {type} ghost={dashed} colour={quiet} /></span>

<style>
	.dot {
		display: inline-flex;
		flex: none;
	}
	/* The square takes no room of its own: the names of the rows stay in line. */
	.dot.square {
		padding: 2px;
		margin: -2px;
		border-radius: 3px;
	}
	.dot.hollow {
		opacity: 0.45;
	}
</style>
