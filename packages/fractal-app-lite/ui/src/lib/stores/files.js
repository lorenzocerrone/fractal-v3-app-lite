// Where the viewer in the page reads the files of a dataset. The application serves
// no file of a dataset: it asks the runner, which starts a read-only server of them,
// and gives its address with a token. That server ends after a time with no request,
// so the viewer asks again when a read fails.
import { api } from '../api.js';

const asked = new Map(); // the name of a dataset → the promise of its answer

/**
 * The files of a dataset: `{url, ome_zarr_version}`. `fresh`: ask the application
 * again, for a server that ended.
 */
export function filesOf(dataset, fresh = false) {
	if (fresh || !asked.has(dataset)) {
		const found = api.post(`/datasets/${encodeURIComponent(dataset)}/files`);
		found.catch(() => asked.get(dataset) === found && asked.delete(dataset));
		asked.set(dataset, found);
	}
	return asked.get(dataset);
}

/** The page left the dataset: its server has no reader. */
export function closeFiles(dataset) {
	if (!asked.has(dataset)) return;
	asked.delete(dataset);
	api.delete(`/datasets/${encodeURIComponent(dataset)}/files`).catch(() => {});
}
