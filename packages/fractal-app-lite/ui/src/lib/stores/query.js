// The selection of the workspace as the query of its address: the step, the node,
// the run and the job on the page. Pure functions, with tests for `node --test`.

export const KEYS = ['step', 'node', 'run', 'job'];

export const nothing = () => ({ step: null, node: null, run: null, job: null });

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

/**
 * How a change of the selection goes in the history of the browser. Another step or
 * another run is a place to come back to, and so is a link from one pane to another.
 * A node or a job is not. A push soon after a push takes its place: arrow keys in a
 * list must not fill the history.
 */
export function historyMode(before, after, { link = false, sincePush = Infinity } = {}) {
	if (same(before, after)) return 'none';
	const place = link || before.step !== after.step || before.run !== after.run;
	if (!place) return 'replace';
	return sincePush < 400 ? 'replace' : 'push';
}
