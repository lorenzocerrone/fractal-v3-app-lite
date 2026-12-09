<script>
	// The dot of a node, in the tree and in the record of the node: a colour for each
	// type. A filled dot is a node with its data, a hollow dot a node whose data a
	// clear removed, a dashed dot a node that does not exist yet.
	let { type, hollow = false, dashed = false } = $props();
</script>

<span class="dot {type}" class:hollow class:dashed></span>

<style>
	.dot {
		width: 9px;
		height: 9px;
		border-radius: 50%;
		background: var(--muted);
		border: 1.5px solid var(--muted);
		flex: none;
	}
	.dot.plate,
	.dot.collection {
		background: var(--ink);
		border-color: var(--ink);
	}
	.dot.image {
		background: var(--accent);
		border-color: var(--accent);
	}
	.dot.label {
		background: var(--ok);
		border-color: var(--ok);
	}
	.dot.table {
		background: var(--temp);
		border-color: var(--temp);
	}
	.dot.auxiliary {
		border-radius: 2px;
		background: var(--offer);
		border-color: var(--offer);
	}
	.dot.hollow {
		background: none;
	}
	.dot.dashed {
		background: none;
		border-style: dashed;
	}
</style>
