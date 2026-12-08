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
import { flow, load, clear, readPreview } from './workflow.svelte.js';
import { history, putRun, putJob, putRuns, runsQuery } from './runs.svelte.js';

let stopEvents = null;
let refreshTimer = null;

export async function start() {
	try {
		[catalog.datasets, catalog.packages] = await Promise.all([
			api.get('/datasets'),
			api.get('/packages')
		]);
		const wanted = localStorage.getItem('dataset');
		const first = catalog.datasets.find((one) => one.name === wanted) || catalog.datasets[0];
		if (first) await select(first.name);
	} catch (error) {
		fail(error);
	}
	page.ready = true;
}

export async function select(name) {
	stopEvents?.();
	page.name = name;
	clear();
	history.run = null;
	history.runs = [];
	history.more = false;
	data.nodes = [];
	data.probes = [];
	if (!name) return;
	localStorage.setItem('dataset', name);
	load(await api.get(path('/workflow')));
	await refresh();
	stopEvents = events(name, receive);
}

/** One message of the server: put each record in place, or read again. */
export function receive(message) {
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
	try {
		const [datasets, nodes, runs, probes] = await Promise.all([
			api.get('/datasets'),
			api.get(path('/nodes')),
			api.get(path(`/runs${runsQuery()}`)),
			api.get(path('/probes'))
		]);
		if (name !== page.name) return;
		catalog.datasets = datasets;
		page.busy = datasets.find((one) => one.name === name)?.busy ?? null;
		data.nodes = nodes;
		putRuns(runs);
		data.probes = probes;
		if (history.run) history.run = await api.get(`/runs/${history.run.run}`);
		await readPreview();
	} catch (error) {
		fail(error);
	}
}

