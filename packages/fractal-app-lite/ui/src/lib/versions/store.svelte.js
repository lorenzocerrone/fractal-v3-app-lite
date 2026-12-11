// The versions of the workflow of the dataset on the page, and the comparisons that
// wait for the person. The panel of the versions reads the list when it opens, and
// again when the server says that something changed while it is open; the workflow
// of each version is read once, since a version does not change. The comparisons
// that are open are read on each news of the server, so the page can offer them.
import { api } from '../api.js';
import { page, path, fail } from '../stores/page.svelte.js';
import { flow, replace, saveNow } from '../stores/workflow.svelte.js';
import { normal } from '../workflow/normal.js';

export const versions = $state({
	open: false, // the panel is on the page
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

/** Read the list of the versions again, and the workflow of each one that the page
 * has not read yet. A workflow that fails to come stays "Reading…" until the next
 * read; the others are put as each one comes. */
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
	for (const one of list) {
		if (one.id in versions.workflows || fetching.has(one.id)) continue;
		fetching.add(one.id);
		api
			.get(path(`/versions/${encodeURIComponent(one.id)}`))
			.then((found) => {
				if (at === entry) versions.workflows = { ...versions.workflows, [one.id]: found.workflow };
			})
			.catch((error) => {
				if (at === entry) fail(error);
			})
			.finally(() => {
				if (at === entry) fetching.delete(one.id);
			});
	}
}

export function openVersions() {
	versions.open = true;
	readVersions();
}

export function closeVersions() {
	versions.open = false;
}

/** The server says that something changed: the open panel reads its list again. */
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

/** A version takes the place of the workflow, as one change that undo takes back: a
 * restore is a write of the workflow. */
export async function restoreVersion(id) {
	const workflow = versions.workflows[id];
	if (!workflow) return;
	replace(normal($state.snapshot(workflow)));
	try {
		await saveNow();
	} catch (error) {
		fail(error);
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
