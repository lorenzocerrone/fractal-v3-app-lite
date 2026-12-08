// The state of the page. The server holds every record: the page holds the draft of
// the workflow, and what it last read.
import { api, events } from './api.js';

export const app = $state({
	ready: false,
	datasets: [],
	packages: [],
	name: null, // the dataset on the page
	tab: 'workflow',
	draft: null, // the workflow as the user edits it
	saved: '', // the JSON of the workflow that the server holds
	saving: false,
	preview: null,
	nodes: [],
	runs: [],
	probes: [],
	busy: null,
	open: null, // the id of the open step card
	highlight: null, // { step, argument }: the nodes to mark in the tree
	run: null, // the run record on the page, with its jobs
	error: null,
	working: null // the request that the page waits for
});

let stopEvents = null;
let previewTimer = null;
let saveTimer = null;
let refreshTimer = null;
let previewNumber = 0;

const path = (rest = '') => `/datasets/${encodeURIComponent(app.name)}${rest}`;

export function fail(error) {
	app.error = error?.message || String(error);
}

/** Run a request of the user: one at a time, with its error on the page. */
export async function act(what, work) {
	app.working = what;
	app.error = null;
	try {
		return await work();
	} catch (error) {
		fail(error);
	} finally {
		app.working = null;
	}
}

export async function start() {
	try {
		[app.datasets, app.packages] = await Promise.all([api.get('/datasets'), api.get('/packages')]);
		const wanted = localStorage.getItem('dataset');
		const first = app.datasets.find((one) => one.name === wanted) || app.datasets[0];
		if (first) await select(first.name);
	} catch (error) {
		fail(error);
	}
	app.ready = true;
}

export async function select(name) {
	stopEvents?.();
	app.name = name;
	app.draft = null;
	app.preview = null;
	app.run = null;
	app.nodes = [];
	app.runs = [];
	app.probes = [];
	app.highlight = null;
	if (!name) return;
	localStorage.setItem('dataset', name);
	const workflow = await api.get(path('/workflow'));
	workflow.scans ??= [];
	workflow.steps ??= [];
	app.saved = JSON.stringify(workflow);
	app.draft = workflow;
	app.open = workflow.steps[0]?.id ?? null;
	await refresh();
	stopEvents = events(name, (message) => {
		app.busy = message.busy;
		clearTimeout(refreshTimer);
		refreshTimer = setTimeout(refresh, 150);
	});
}

/** Read again what the server holds for the dataset. */
export async function refresh() {
	if (!app.name) return;
	const name = app.name;
	try {
		const [datasets, nodes, runs, probes] = await Promise.all([
			api.get('/datasets'),
			api.get(path('/nodes')),
			api.get(path('/runs')),
			api.get(path('/probes'))
		]);
		if (name !== app.name) return;
		app.datasets = datasets;
		app.busy = datasets.find((one) => one.name === name)?.busy ?? null;
		app.nodes = nodes;
		app.runs = runs;
		app.probes = probes;
		if (app.run) app.run = await api.get(`/runs/${app.run.run}`);
		await readPreview();
	} catch (error) {
		fail(error);
	}
}

async function readPreview() {
	if (!app.name || !app.draft) return;
	const number = ++previewNumber;
	const preview = await api.post(path('/preview'), { workflow: $state.snapshot(app.draft) });
	if (number === previewNumber) app.preview = preview;
}

async function save() {
	if (!app.name || !app.draft) return;
	const workflow = $state.snapshot(app.draft);
	const text = JSON.stringify(workflow);
	if (text === app.saved) return;
	app.saving = true;
	try {
		await api.put(path('/workflow'), workflow);
		app.saved = text;
	} catch (error) {
		fail(error);
	} finally {
		app.saving = false;
	}
}

/** The draft changed: the preview reads the draft soon, and the server stores it. */
export function edited() {
	clearTimeout(previewTimer);
	previewTimer = setTimeout(() => readPreview().catch(fail), 150);
	clearTimeout(saveTimer);
	saveTimer = setTimeout(save, 500);
}

export async function saveNow() {
	clearTimeout(saveTimer);
	await save();
}

export const dirty = () => app.draft !== null && JSON.stringify(app.draft) !== app.saved;

// The task definitions -------------------------------------------------------------

export function taskOf(ref, kind = 'tasks') {
	if (!ref) return null;
	const manifest = app.packages.find(
		(one) => one.package === ref.package && one.version === ref.version
	);
	return (manifest?.[kind] || []).find((task) => task.name === ref.name) ?? null;
}

export function allTasks(kind = 'tasks') {
	return app.packages.flatMap((manifest) =>
		(manifest[kind] || []).map((task) => ({
			ref: { package: manifest.package, name: task.name, version: manifest.version },
			task
		}))
	);
}

export const stepState = (id) => app.preview?.preview?.steps.find((one) => one.step === id);
export const stepCounts = (id) => app.preview?.counts?.find((one) => one.step === id);

/** A value for each required parameter of a schema, so that a new step is valid soon. */
export function defaults(schema) {
	const values = {};
	for (const [name, property] of Object.entries(schema?.properties || {})) {
		if (property.default !== undefined) values[name] = property.default;
		else if ((schema.required || []).includes(name)) {
			values[name] = property.type === 'string' ? name.replace(/_name$/, '') : 0;
		}
	}
	return values;
}

export function uniqueId(base, taken) {
	let id = base;
	let number = 1;
	while (taken.includes(id)) id = `${base}_${++number}`;
	return id;
}

// The requests ---------------------------------------------------------------------

export const createDemo = () =>
	act('demo', async () => {
		const dataset = await api.post('/demo', {});
		app.packages = await api.get('/packages');
		app.datasets = await api.get('/datasets');
		await select(dataset.name);
	});

export const registerDataset = (name, folder) =>
	act('register', async () => {
		const dataset = await api.post('/datasets', { name, folder, ome_zarr_version: '0.5' });
		app.datasets = await api.get('/datasets');
		await select(dataset.name);
		return true;
	});

export const scan = (scans) =>
	act('scan', async () => {
		await saveNow();
		// A scan request names its scans: with none given, each scan of the workflow.
		const all = (app.draft?.scans ?? []).map((one) => one.id);
		await api.post(path('/scan'), { scans: scans ?? all });
		await refresh();
	});

export const run = () =>
	act('run', async () => {
		await saveNow();
		const started = await api.post(path('/runs'));
		app.run = await api.get(`/runs/${started.run}`);
		await refresh();
	});

export const stop = (id) => act('stop', () => api.post(`/runs/${id}/stop`));

export const showRun = (id) =>
	act(null, async () => {
		app.run = await api.get(`/runs/${id}`);
	});

export const sync = () =>
	act('sync', async () => {
		const result = await api.post(path('/sync'));
		await refresh();
		return result;
	});

export const forget = () =>
	act('forget', async () => {
		await api.delete(path());
		app.datasets = await api.get('/datasets');
		await select(app.datasets[0]?.name ?? null);
	});

export const deleteNodes = (nodes, dry) =>
	act(dry ? null : 'delete', async () => {
		const result = await api.post(path('/delete'), { nodes, dry });
		if (!dry) await refresh();
		return result;
	});

export const registerPackage = (body) =>
	act('package', async () => {
		await api.post('/packages', body);
		app.packages = await api.get('/packages');
		await refresh();
		return true;
	});

export const jobLog = (job) => api.get(`/jobs/${job}/log`);
