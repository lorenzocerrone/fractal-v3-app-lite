// The tree of the dataset as a list of rows: what the pane draws, one row for a
// node, in the order of the tree. Pure functions, with tests for `node --test`.
import { nodeKey } from '../stores/query.js';

const order = (a, b) =>
	Number(Boolean(a.id)) - Number(Boolean(b.id)) ||
	a.path.localeCompare(b.path, undefined, { numeric: true }) ||
	(a.id || '').localeCompare(b.id || '', undefined, { numeric: true });

/**
 * The nodes as a tree: the root, and the children of each node by its key. A node
 * that does not exist yet (`ghosts`) has its place among the others.
 */
export function treeOf(nodes, ghosts = []) {
	const children = new Map();
	const byKey = new Map();
	let root = null;
	for (const node of [...nodes, ...ghosts]) {
		const key = nodeKey(node);
		if (byKey.has(key)) continue; // a node that exists comes first, and wins
		byKey.set(key, node);
		if (!node.parent) {
			root = root ?? node;
			continue;
		}
		const above = nodeKey(node.parent);
		if (!children.has(above)) children.set(above, []);
		children.get(above).push(node);
	}
	for (const list of children.values()) list.sort(order);
	return { root, children, byKey };
}

/**
 * The rows to draw. `collapsed`: the keys of the closed nodes. `marks`: the marks of
 * the lens. A row says how many marked nodes are inside its node (`marked`), so a
 * closed node shows that it holds one. With `only`, a row is a marked node or a node
 * above one: the rest of the tree is left out, and a closed node is open.
 */
export function rowsOf(tree, { collapsed = new Set(), marks = new Map(), only = false } = {}) {
	const rows = [];
	if (!tree.root) return rows;
	// How many marked nodes each node holds.
	const inside = new Map();
	if (marks.size) {
		const count = (node) => {
			let sum = 0;
			for (const child of tree.children.get(nodeKey(node)) || []) {
				sum += count(child) + (marks.has(nodeKey(child)) ? 1 : 0);
			}
			if (sum) inside.set(nodeKey(node), sum);
			return sum;
		};
		count(tree.root);
	}
	const kept = (node) => marks.has(nodeKey(node)) || inside.has(nodeKey(node));
	const walk = (node, depth) => {
		const key = nodeKey(node);
		const all = tree.children.get(key) || [];
		const below = only ? all.filter(kept) : all;
		const closed = !only && collapsed.has(key);
		rows.push({
			key,
			node,
			depth,
			below: below.length,
			closed,
			mark: marks.get(key) ?? null,
			marked: inside.get(key) || 0
		});
		if (!closed) for (const child of below) walk(child, depth + 1);
	};
	walk(tree.root, 0);
	return rows;
}

/** The keys of the nodes above a node, the nearest first: to open the way to it. */
export function above(tree, key) {
	const found = [];
	let node = tree.byKey.get(key);
	while (node?.parent) {
		const parent = nodeKey(node.parent);
		found.push(parent);
		node = tree.byKey.get(parent);
	}
	return found;
}

/** The slice of the rows that a window of the list shows, with rows of one height. */
export function windowOf(count, { top = 0, height = 0, row = 22, more = 12 } = {}) {
	const first = Math.max(0, Math.floor(top / row) - more);
	const last = Math.min(count, Math.ceil((top + height) / row) + more);
	return { first, last: Math.max(first, last), before: first * row, after: Math.max(0, count - last) * row };
}
