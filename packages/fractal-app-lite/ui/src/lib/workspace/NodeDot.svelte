<script>
	// The mark of a node in the tree: the icon of its type (`lib/ui/NodeIcon`), the same
	// as in the graph and the editor, in the grey of a scan. `picked`, for a node that
	// the lens of the dataset pane picks: the icon is white on a square of the full
	// colour of the step that made the node (`colour`), or of the grey of a scan where
	// no step did. Every other icon is the same grey (the user, 2026-12-15).
	// A node whose data a clear removed is faint, a node that does not exist yet is dashed.
	import { NodeIcon } from '../ui/index.js';

	let { type, hollow = false, dashed = false, colour = undefined, picked = false } = $props();

	const fill = $derived(picked ? (colour ?? 'var(--offer)') : null);
</script>

<span class="dot {type}" class:hollow class:square={picked} style:background={fill}><NodeIcon {type} ghost={dashed} colour={picked ? 'var(--card)' : undefined} /></span>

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
