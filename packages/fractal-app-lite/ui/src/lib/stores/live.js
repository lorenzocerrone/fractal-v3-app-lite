// The dataset on the page, and what the server tells about it while it changes.
//
// The server sends typed events on one websocket for each dataset: the runs and the
// jobs that changed, as records, which the page puts in place; and ``refresh`` when
// the nodes, the probes or anything else changed, for which the page reads again what
// the server holds. ``resync`` is a refresh too: the page missed events.
import { api, events } from '../api.js';
import { page, path, fail } from './page.svelte.js';
import { catalog } from './catalog.svelte.js';
import { data } from './data.svelte.js';
import { closeFiles } from './files.js';
import { load, clear, flush, readPreview } from './workflow.svelte.js';
import { history, putRun, putJob, newestRuns, noRun, readRunAgain } from './runs.svelte.js';

let stopEvents = null;
let refreshTimer = null;
// The page enters one dataset at a time. An answer that comes after the page went
// on to another dataset belongs to an earlier entry, and is dropped: without this,
// the workflow of one dataset can land in the page of another, and be saved there.
let entry = 0;
// The save of the draft of the dataset that the page left.
let left = Promise.resolve();

/** What every page reads at its start: the projects and the task packages. */
export async function start() {
	try {
		[catalog.datasets, catalog.packages] = await Promise.all([
			api.get('/datasets'),
			api.get('/packages')
		]);
	} catch (error) {
		fail(error);
	}
	page.ready = true;
}

/** Leave the dataset on the page: its draft goes to the server, and the page is empty. */
export function leave() {
	entry++;
	stopEvents?.();
	stopEvents = null;
	clearTimeout(refreshTimer);
	const saved = flush();
	left = left.then(() => saved);
	clear();
	noRun();
	history.runs = [];
	history.more = false;
	data.nodes = [];
	data.probes = [];
	if (page.name) closeFiles(page.name); // the viewer of this page was its reader
	page.name = null;
	page.busy = null;
}

/**
 * Put a dataset on the page. True when the page holds it; false when the server has
 * no such dataset, or when the page went on to another one in the meantime.
 */
export async function enter(name) {
	leave();
	page.missing = null;
	if (!name) return false;
	const mine = entry;
	// The draft of the dataset before is on the server first: it can be this dataset.
	await left;
	if (mine !== entry) return false;
	let workflow;
	try {
		workflow = await api.get(`/datasets/${encodeURIComponent(name)}/workflow`);
	} catch (error) {
		if (mine !== entry) return false;
		if (error.status === 404) page.missing = name;
		else fail(error);
		return false;
	}
	if (mine !== entry) return false;
	page.name = name;
	load(workflow);
	// The list of the projects shows the one that the user opened last first.
	api.post(`/datasets/${encodeURIComponent(name)}/open`).catch(() => {});
	await refresh();
	if (mine !== entry) return false;
	stopEvents = events(name, receive);
	return true;
}

/** One message of the server: put each record in place, or read again. */
export function receive(message) {
	if (!page.name) return;
	page.busy = message.busy ?? null;
	for (const summary of message.runs || []) putRun(summary);
	for (const job of message.jobs || []) putJob(job);
	if (message.refresh || message.resync) {
		clearTimeout(refreshTimer);
		refreshTimer = setTimeout(refresh, 150);
	}
}

/** Read again what the server holds for the dataset. */
export async function refresh() {
	if (!page.name) return;
	const name = page.name;
	const mine = entry;
	const gone = () => mine !== entry || name !== page.name;
	try {
		const newest = newestRuns();
		const [datasets, nodes, runs, probes] = await Promise.all([
			api.get('/datasets'),
			api.get(path('/nodes')),
			api.get(path(`/runs${newest.query}`)),
			api.get(path('/probes'))
		]);
		if (gone()) return;
		catalog.datasets = datasets;
		page.busy = datasets.find((one) => one.name === name)?.busy ?? null;
		data.nodes = nodes;
		newest.put(runs);
		data.probes = probes;
		await readRunAgain();
		if (gone()) return;
		await readPreview();
	} catch (error) {
		if (!gone()) fail(error);
	}
}
