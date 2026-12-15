// The selection of the workspace as the query of its address: what the centre shows,
// and the step, the node, the run, the job and the comparison on the page. Pure
// functions, with tests for `node --test`.
import { madeBy } from '../workspace/made.js';

// `show` says what the centre shows. The other keys are the memory of each kind: a
// node in the centre keeps the step, so "back to the step" finds it. `with` holds
// the two sides of the changes.
export const KEYS = ['show', 'step', 'node', 'run', 'job', 'comparison', 'with'];

/** The kinds of the centre. With no `show`, the centre shows the step. */
export const SHOWS = ['step', 'workflow', 'run', 'node', 'history', 'changes', 'comparison'];

export const nothing = () => Object.fromEntries(KEYS.map((key) => [key, null]));

/** The key of a node in the page: its path and its id. */
export const nodeKey = (ref) => `${ref.path}|${ref.id ?? ''}`;

/** The node reference of a key. An id holds no `|`, a path can. */
export function refOf(key) {
	const at = key.lastIndexOf('|');
	if (at < 0) return { path: key, id: null };
	return { path: key.slice(0, at), id: key.slice(at + 1) || null };
}

/** The selection that a query names. A key that the query does not hold is null. */
export function readQuery(search) {
	const params = new URLSearchParams(search);
	const found = nothing();
	for (const key of KEYS) found[key] = params.get(key) || null;
	if (!SHOWS.includes(found.show)) found.show = null;
	return found;
}

/** The query of a selection, with its keys in one order; empty for no selection. */
export function writeQuery(selection) {
	const params = new URLSearchParams();
	for (const key of KEYS) if (selection[key]) params.set(key, selection[key]);
	const text = params.toString().replaceAll('%2F', '/');
	return text ? `?${text}` : '';
}

export const same = (a, b) => KEYS.every((key) => (a[key] ?? null) === (b[key] ?? null));

/** The kind that the centre shows for a selection: its `show`, or the step. */
export const showOf = (selection) => selection.show ?? 'step';

/** The value of `with`: the two sides of the changes, from `a` to `b`. */
export const withOf = (a, b) => `${a}..${b}`;

/** The two sides of a value of `with`, or null. An id holds no `..`. */
export function sidesOfWith(value) {
	const at = value?.indexOf('..') ?? -1;
	if (at <= 0 || at + 2 >= value.length) return null;
	return [value.slice(0, at), value.slice(at + 2)];
}

/**
 * What is in the centre: the kind that it shows and the id of the thing, by the key
 * of its kind (the workflow and the history have none). `filled`: the kinds whose
 * view is built; any other kind shows the step in its place. `step`: the step or the
 * scan that the step editor shows, which the page chooses when the selection has none.
 */
export function centreOf(selection, filled, step = selection.step) {
	const kind = showOf(selection);
	if (kind === 'step' || !filled.includes(kind)) return { kind: 'step', id: step ?? null };
	const ids = { run: selection.run, node: selection.node, comparison: selection.comparison, changes: selection.with };
	return { kind, id: ids[kind] ?? null };
}

/**
 * What is related to the centre: the steps and the nodes (by their keys) that the
 * side panes mark. The step that made the node in the centre; for a comparison, its
 * two sides and the steps that made them. `nodes`: the node records of the dataset;
 * `comparisons`: the comparisons that the page holds; `steps`: the steps of the
 * workflow, which tell the step of a node that has no owner (`madeBy`).
 */
export function relatedOf(centre, { nodes = [], comparisons = [], steps = [] } = {}) {
	const related = { steps: [], nodes: [] };
	const owner = (key) => {
		const node = nodes.find((one) => nodeKey(one) === key);
		if (node?.owner) return node.owner;
		const at = node ? madeBy(node, steps) : -1;
		return at < 0 ? undefined : steps[at].id;
	};
	const add = (list, value) => value && !list.includes(value) && list.push(value);
	if (centre.kind === 'node' && centre.id) add(related.steps, owner(centre.id));
	if (centre.kind === 'comparison' && centre.id) {
		const comparison = comparisons.find((one) => one.id === centre.id);
		for (const side of comparison ? [comparison.a, comparison.b] : []) {
			const key = nodeKey({ path: side.node, id: null });
			add(related.nodes, key);
			add(related.steps, owner(key));
		}
	}
	return related;
}

/**
 * How a change of the selection goes in the history of the browser. Another view of
 * the centre is a place to come back to, and so is another step, another run,
 * another comparison or other changes, and a link from one pane to another. A node
 * or a job is not. A push soon after a push takes its place: arrow keys in a list
 * must not fill the history.
 */
export function historyMode(before, after, { link = false, sincePush = Infinity } = {}) {
	if (same(before, after)) return 'none';
	const place =
		link || showOf(before) !== showOf(after) || ['step', 'run', 'comparison', 'with'].some((key) => (before[key] ?? null) !== (after[key] ?? null));
	if (!place) return 'replace';
	return sincePush < 400 ? 'replace' : 'push';
}
