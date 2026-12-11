// The plate view of the dataset: the wells of each plate on their grid, each in the
// colour of its state. A well is placed by the values `row` and `column` that it
// holds (the demo and the CellVoyager converter write them), or else by its name,
// "B/03". Its state is the one of the scale (`lib/ui/states.js`) that matters most
// among the marks of the lens inside it, and the jobs of the run that is active.
// Pure functions on the tree of `workspace/rows.js`, with tests for `node --test`.
import { nodeKey } from '../stores/query.js';
import { STATES } from '../words.js';
import { STATES as SCALE } from '../ui/states.js';

const byName = (a, b) => a.localeCompare(b, undefined, { numeric: true });

/** The row and the column of a well: from its values, or from its name. */
export function placeOf(well) {
	const values = well.fractal?.values || {};
	if (values.row != null && values.column != null) return { row: String(values.row), column: String(values.column) };
	for (const name of [well.name, well.path]) {
		const parts = (name || '').split('/');
		if (parts.length >= 2) return { row: parts.at(-2), column: parts.at(-1) };
	}
	return null;
}

/**
 * The plates of a tree, in the order of the tree: each with its node, its rows and
 * its columns in order, and its wells by `row|column`. A well that has no place is
 * left out (`unplaced` counts them).
 */
export function platesOf(tree) {
	const plates = [];
	for (const node of tree.byKey.values()) {
		if (node.type !== 'plate') continue;
		const key = nodeKey(node);
		const rows = new Set();
		const columns = new Set();
		const wells = new Map();
		let unplaced = 0;
		for (const child of tree.children.get(key) || []) {
			if (child.type !== 'well') continue;
			const place = placeOf(child);
			if (!place) {
				unplaced += 1;
				continue;
			}
			rows.add(place.row);
			columns.add(place.column);
			wells.set(`${place.row}|${place.column}`, { key: nodeKey(child), node: child, ...place });
		}
		plates.push({ key, node, rows: [...rows].sort(byName), columns: [...columns].sort(byName), wells, unplaced });
	}
	return plates;
}

/** The key of the well that holds a node, or the node itself when it is a well. */
export function wellOf(tree, key) {
	let node = tree.byKey.get(key);
	while (node) {
		if (node.type === 'well') return nodeKey(node);
		node = node.parent ? tree.byKey.get(nodeKey(node.parent)) : null;
	}
	return null;
}

/** The states of the scale in the order of what a well says first: what happens
 * now, what went wrong, then what the next run does. */
export const ORDER = ['running', 'failed', 'blocked', 'deleted', 'rerun', 'new', 'queued', 'exists'];

/** The state of the scale of a mark: the colour of `lib/words.js` (`maybe` is the
 * colour of `rerun`; `cleared` has none). */
const scaleOf = (state) => (state ? (STATES[state]?.scale ?? null) : null);

/**
 * The state of each well, by its key: `{ state, counts, marked, exists }`.
 * `marks`: the marks of the lens. `jobs`: the jobs of the run on the page, with
 * their `primary` node and their `state`, when that run is the one to show. A job
 * counts as failed only when it is to blame: not when the user stopped it (the
 * runner says `cancelled`), and not with `blame` false, when the framework failed.
 * `counts`: the marked nodes inside the well, by the state of their mark (the keys
 * of `lib/words.js`). `marked`: every marked node inside it. `exists`: it holds an
 * image with its data. `state`: the state of the scale that the well shows, or null
 * for a well with nothing to say.
 */
export function wellStates(tree, plates, { marks = new Map(), jobs = [], blame = true } = {}) {
	const found = new Map();
	for (const plate of plates) {
		for (const well of plate.wells.values()) found.set(well.key, { state: null, counts: {}, marked: 0, exists: false, jobs: {} });
	}
	if (!found.size) return found;
	for (const node of tree.byKey.values()) {
		if (node.type !== 'image' || node.ghost || node.state === 'no_data') continue;
		const at = found.get(wellOf(tree, nodeKey(node)));
		if (at) at.exists = true;
	}
	for (const [key, mark] of marks) {
		const at = found.get(wellOf(tree, key));
		if (!at) continue;
		at.marked += 1;
		if (mark.state) at.counts[mark.state] = (at.counts[mark.state] || 0) + 1;
	}
	for (const job of jobs) {
		if (!job.primary) continue;
		const at = found.get(wellOf(tree, nodeKey(job.primary)));
		const failed = job.state === 'failed' && blame && job.error !== 'cancelled';
		const state = job.state === 'running' ? 'running' : failed ? 'failed' : null;
		if (at && state) at.jobs[state] = (at.jobs[state] || 0) + 1;
	}
	for (const at of found.values()) {
		const present = new Set([
			...Object.keys(at.jobs),
			...Object.keys(at.counts).map(scaleOf),
			...(at.exists ? ['exists'] : [])
		]);
		at.state = ORDER.find((state) => present.has(state)) ?? null;
	}
	return found;
}

/** How many wells show each state, in the order of the legend of the scale. */
export function legendOf(states) {
	const count = {};
	for (const { state } of states.values()) if (state) count[state] = (count[state] || 0) + 1;
	return SCALE.filter((state) => count[state]).map((state) => ({ state, count: count[state] }));
}
