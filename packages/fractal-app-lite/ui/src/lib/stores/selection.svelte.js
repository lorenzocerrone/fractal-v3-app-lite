// What the user selected in the workspace of a project: a step or a scan, a node, a
// run and a job. Every pane reads it, and the address of the page holds it, so a
// reload, a link and the back button keep it.
//
// The page shows a change at once, and the address follows. `adopt` reads the address
// when the browser changed it: a link, back and forward, the first load.
import { goto } from '$app/navigation';
import { readQuery, writeQuery, historyMode, nothing } from './query.js';

export const selection = $state(nothing());

let lastPush = 0;
// The queries that this module asked the browser for, and the last one. An address
// that comes back for an earlier one must not undo a later change.
let asked = new Set();
let latest = null;

/**
 * Change a part of the selection. `link`: the change is a jump from one pane to
 * another, a place to come back to. `replace`: a correction, never a new place.
 */
export function select(patch, { link = false, replace = false } = {}) {
	const before = $state.snapshot(selection);
	const after = { ...before, ...patch };
	let mode = historyMode(before, after, { link, sincePush: Date.now() - lastPush });
	if (mode === 'none') return;
	if (replace) mode = 'replace';
	Object.assign(selection, after);
	if (mode === 'push') lastPush = Date.now();
	const query = writeQuery(after);
	latest = query;
	asked.add(query);
	goto(`${location.pathname}${query}`, {
		replaceState: mode === 'replace',
		keepFocus: true,
		noScroll: true
	}).catch(() => {});
}

/** The address of the page changed: the selection is what it names. */
export function adopt(url) {
	const found = readQuery(url.search);
	const query = writeQuery(found);
	if (asked.has(query)) {
		if (query !== latest) {
			asked.delete(query);
			return;
		}
		asked.clear();
	}
	Object.assign(selection, found);
}

/** The page left the project: nothing is selected. */
export function deselect() {
	Object.assign(selection, nothing());
	asked.clear();
	latest = null;
}
