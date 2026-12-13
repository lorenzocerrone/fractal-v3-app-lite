// What the user selected in the workspace of a project: what the centre shows, a
// step or a scan, a node, a run, a job, a comparison and the two sides of the
// changes. Every pane reads it, and the address of the page holds it, so a reload, a
// link and the back button keep it.
//
// The page shows a change at once, and the address follows. `adopt` reads the address
// when the browser changed it: a link, back and forward, the first load.
import { goto } from '$app/navigation';
import { FILLED } from '../centre/views.js';
import { asks } from '../versions/store.svelte.js';
import { data } from './data.svelte.js';
import { set } from './layout.svelte.js';
import { readQuery, writeQuery, historyMode, nothing, centreOf, relatedOf } from './query.js';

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
	// A step that is chosen goes to the centre, wherever the click was ("show the
	// step in the editor"), unless the change says what the centre shows.
	if (patch.step && !('show' in patch)) patch = { ...patch, show: null };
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

/**
 * What is in the centre: `{ kind, id }`, the kind that the centre shows and the id of
 * the thing. `step`: the step or the scan in the step editor, when the page chose it.
 */
export const inCentre = (step = selection.step) => centreOf(selection, FILLED, step);

/** What is related to the centre: `{ steps, nodes }`, the rows that the side panes mark. */
export const related = (step = selection.step) =>
	relatedOf(inCentre(step), { nodes: data.nodes, comparisons: asks.open });

/**
 * Show a run, with its jobs: the drawer opens on it. `run`: its id, or null for the
 * run that the page follows (the active one, or the last). `job`: a job of the run,
 * whose log shows. `link`: as for `select`. With no argument, the address already
 * names the run, and the drawer only opens.
 */
export function openRun(run, { job = null, link = false } = {}) {
	if (run !== undefined) {
		if (!job) set('drawerTab', 'run');
		select({ run, job }, { link });
	}
	set('drawerOpen', true);
}
