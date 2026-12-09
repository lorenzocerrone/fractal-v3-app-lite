// The requests of the user. Each one runs through ``act``: one at a time, with its
// error on the page.
import { api } from '../api.js';
import { page, path, act } from './page.svelte.js';
import { catalog } from './catalog.svelte.js';
import { flow, saveNow } from './workflow.svelte.js';
import { history } from './runs.svelte.js';
import { select, refresh } from './live.js';

export const createDemo = () =>
	act('demo', async () => {
		const dataset = await api.post('/demo', {});
		catalog.packages = await api.get('/packages');
		catalog.datasets = await api.get('/datasets');
		await select(dataset.name);
	});

export const registerDataset = (name, folder) =>
	act('register', async () => {
		const dataset = await api.post('/datasets', { name, folder, ome_zarr_version: '0.5' });
		catalog.datasets = await api.get('/datasets');
		await select(dataset.name);
		return true;
	});

export const scan = (scans) =>
	act('scan', async () => {
		await saveNow();
		// A scan request names its scans: with none given, each scan of the workflow.
		const all = (flow.draft?.scans ?? []).map((one) => one.id);
		await api.post(path('/scan'), { scans: scans ?? all });
		await refresh();
	});

export const run = () =>
	act('run', async () => {
		await saveNow();
		const started = await api.post(path('/runs'));
		history.run = await api.get(`/runs/${started.run}`);
		await refresh();
	});

export const stop = (id) => act('stop', () => api.post(`/runs/${id}/stop`));

export const sync = () =>
	act('sync', async () => {
		const result = await api.post(path('/sync'));
		await refresh();
		return result;
	});

export const forget = () =>
	act('forget', async () => {
		// The draft is on the server before the dataset goes: no save comes after.
		await saveNow();
		await api.delete(path());
		catalog.datasets = await api.get('/datasets');
		await select(catalog.datasets[0]?.name ?? null);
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
		catalog.packages = await api.get('/packages');
		await refresh();
		return true;
	});


/** Open a node in napari on the machine of the server. True when it started. */
export const view = (nodePath) =>
	act('view', async () => {
		await api.post(path('/view'), { path: nodePath });
		return true;
	});
