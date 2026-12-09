// The requests of the user. Each one runs through ``act``: one at a time, with its
// error on the page.
import { api } from '../api.js';
import { page, path, act } from './page.svelte.js';
import { catalog } from './catalog.svelte.js';
import { flow, saveNow } from './workflow.svelte.js';
import { history } from './runs.svelte.js';
import { refresh } from './live.js';
import { set } from './layout.svelte.js';
import { select } from './selection.svelte.js';

// The two requests that create a project give its record: the page goes to it.
export const createDemo = () =>
	act('demo', async () => {
		const dataset = await api.post('/demo', {});
		catalog.packages = await api.get('/packages');
		catalog.datasets = await api.get('/datasets');
		return dataset;
	});

export const registerDataset = (name, folder) =>
	act('register', async () => {
		const dataset = await api.post('/datasets', { name, folder, ome_zarr_version: '0.5' });
		catalog.datasets = await api.get('/datasets');
		return dataset;
	});

/** Remove a project from the application. The folder of its dataset stays. */
export const removeProject = (name) =>
	act('remove', async () => {
		await api.delete(`/datasets/${encodeURIComponent(name)}`);
		catalog.datasets = await api.get('/datasets');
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
		// The page follows the new run, and shows its jobs.
		select({ run: null, job: null });
		set('drawerOpen', true);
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
