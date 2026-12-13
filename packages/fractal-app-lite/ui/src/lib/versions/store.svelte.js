// The versions of the workflow of the dataset on the page, and the comparisons that
// wait for the person. A view that shows the versions (the history, the changes)
// follows them: the list is read when it opens, and again when the server says that
// something changed while one is open. The workflow of a version is read when a view
// needs it, once, since a version does not change. The comparisons that are open are
// read on each news of the server, so the page can offer them.
import { api } from '../api.js';
import { page, path, fail } from '../stores/page.svelte.js';
import { flow, replace, saveNow, undo, takeTheirs } from '../stores/workflow.svelte.js';
import { normal } from '../workflow/normal.js';

export const versions = $state({
	open: 0, // the views on the page that follow the versions
	list: null, // [{ id, name, time, author }], the newest first; null: not read yet
	workflows: {}, // the workflow of each version that the page read, by id
	saving: false
});

export const asks = $state({
	open: [], // the comparisons that wait for a choice
	aside: [] // the ids that the person put aside with "Later"
});

// The dataset that the answers are for: `forgetVersions` alone counts it, and an
// answer for another dataset is dropped. A newer read of the list wins over an older
// one; a workflow is kept whichever read fetched it, since a version never changes.
let entry = 0;
let reads = 0;
let comparisonReads = 0;
const fetching = new Set(); // the ids whose workflow is on its way

/** The page left the dataset: nothing of it stays. */
export function forgetVersions() {
	entry++;
	reads++;
	comparisonReads++;
	fetching.clear();
	versions.list = null;
	versions.workflows = {};
	versions.saving = false;
	asks.open = [];
	asks.aside = [];
}

/** Read the list of the versions again. */
export async function readVersions() {
	if (!page.name) return;
	const mine = ++reads;
	const at = entry;
	let list;
	try {
		list = await api.get(path('/versions'));
	} catch (error) {
		if (mine === reads) fail(error);
		return;
	}
	if (mine !== reads || at !== entry) return;
	versions.list = list;
}

/** Read the workflow of a version, once: a view needs it (a row of the history in
 * view, a side of the changes). A workflow that fails to come is asked again at the
 * next need. */
export function readWorkflowOf(id) {
	if (!page.name || !id || id in versions.workflows || fetching.has(id)) return;
	const at = entry;
	fetching.add(id);
	api
		.get(path(`/versions/${encodeURIComponent(id)}`))
		.then((found) => {
			if (at === entry) versions.workflows = { ...versions.workflows, [id]: found.workflow };
		})
		.catch((error) => {
			if (at === entry) fail(error);
		})
		.finally(() => {
			if (at === entry) fetching.delete(id);
		});
}

/** A view of the versions is on the page: it reads the list, and follows it until
 * the function that this returns is called. */
export function followVersions() {
	versions.open++;
	readVersions();
	return () => {
		versions.open = Math.max(0, versions.open - 1);
	};
}

/** The server says that something changed: a view that follows the versions reads
 * the list again. */
export function versionsChanged() {
	if (versions.open) readVersions();
}

/** Keep the workflow of the page under a name: the draft as the person sees it. */
export async function saveVersion(name) {
	versions.saving = true;
	try {
		await api.post(path('/versions'), { name, workflow: $state.snapshot(flow.draft) });
		await readVersions();
		return true;
	} catch (error) {
		fail(error);
		return false;
	} finally {
		versions.saving = false;
	}
}

/**
 * A version takes the place of the workflow, as one change that undo takes back: a
 * restore is a write of the workflow, sent with the revision that the page read
 * (`If-Match`). `workflow`: the workflow of the version, when the caller holds it.
 * The answer: { state, author }. `state`: 'restored'; 'refused' when another wrote
 * the workflow since the page read it (the server keeps theirs, and the page takes
 * it: nothing of the restore stays), with the name of the agent when the page knows
 * it; or 'failed'.
 */
export async function restoreVersion(id, workflow = versions.workflows[id]) {
	if (!workflow || flow.theirs) return { state: 'failed', author: null };
	replace(normal($state.snapshot(workflow)));
	try {
		await saveNow();
		return { state: 'restored', author: null };
	} catch (error) {
		if (!flow.theirs) {
			fail(error);
			return { state: 'failed', author: null };
		}
		const author = flow.theirs.author?.kind === 'agent' ? (flow.theirs.author.name ?? null) : null;
		// The server refused the write: the workflow of another came first. The restore
		// goes, and the page shows what the server holds; undo finds the draft of before.
		undo();
		takeTheirs();
		return { state: 'refused', author };
	}
}

/** Read the comparisons that wait for a choice. */
export async function readComparisons() {
	if (!page.name) return;
	const mine = ++comparisonReads;
	try {
		const open = await api.get(path('/comparisons?state=open'));
		if (mine === comparisonReads) asks.open = open;
	} catch (error) {
		// A server of before the comparisons has no such list: the page offers none.
		if (mine === comparisonReads && error.status !== 404) fail(error);
	}
}

/** The person puts the comparisons of the offer aside: a new one is offered again. */
export function putAside(ids) {
	asks.aside = [...new Set([...asks.aside, ...ids])];
}
