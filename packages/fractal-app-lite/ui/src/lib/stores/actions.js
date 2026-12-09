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

/**
 * A new project: `body` holds its title, its folder, and what it starts from. The
 * answer is its record, or nothing when the server refuses: the reason is on the page.
 */
export const createProject = (body) =>
	act('register', async () => {
		const dataset = await api.post('/datasets', { ome_zarr_version: '0.5', ...body });
		catalog.datasets = await api.get('/datasets');
		return dataset;
	});

/**
 * What a request for a new project does, and why the server refuses it: nothing is
 * written. This is no request of the user: the page asks while the user types, and
 * an error is an answer with one reason.
 */
export async function planProject(body) {
	try {
		return await api.post('/datasets', { ome_zarr_version: '0.5', ...body, dry: true });
	} catch (error) {
		return { state: null, reasons: [error.message], warnings: [] };
	}
}

/** A new title or a new description of a project. */
export const changeProject = (name, change) =>
	act('project', async () => {
		const dataset = await api.patch(`/datasets/${encodeURIComponent(name)}`, change);
		catalog.datasets = await api.get('/datasets');
		return dataset;
	});

/** The project as a file: for a copy of it. */
export const exportProject = (name) => api.get(`/datasets/${encodeURIComponent(name)}/export`);

/** The folders inside a folder of the machine of the runner. */
export const folders = (path, hidden = false) => {
	const query = new URLSearchParams();
	if (path) query.set('path', path);
	if (hidden) query.set('hidden', 'true');
	return api.get(`/fs?${query}`);
};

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
		set('drawerTab', 'run');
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
