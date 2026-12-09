// The task packages for the Tasks page: where each one runs, what uses it, and what
// the place holds that is not registered. `catalog.packages` holds the manifests.
import { api } from '../api.js';
import { act, fail } from './page.svelte.js';
import { catalog } from './catalog.svelte.js';

export const packages = $state({ status: null });

/** Read the status again. This is no request of the user: it runs when the page shows. */
export async function readStatus() {
	try {
		packages.status = await api.get('/packages/status');
	} catch (error) {
		fail(error);
	}
}

// A change of the packages changes what a project says about its workflow too.
async function again(status = null) {
	const [manifests, datasets, read] = await Promise.all([
		api.get('/packages'),
		api.get('/datasets'),
		status ?? api.get('/packages/status')
	]);
	catalog.packages = manifests;
	catalog.datasets = datasets;
	packages.status = read;
}

/** Register a package: `{ command }` or `{ manifest }`. The answer is its manifest. */
export const registerPackage = (body) =>
	act('package', async () => {
		const manifest = await api.post('/packages', body);
		await again();
		return manifest;
	});

/** Remove a package from the application. `force`: also when a project uses it. */
export const unregisterPackage = (one, force = false) =>
	act('package', async () => {
		const where = `/packages/${encodeURIComponent(one.package)}/${encodeURIComponent(one.version)}`;
		const answer = await api.delete(`${where}${force ? '?force=true' : ''}`);
		await again();
		return answer;
	});

/** Read again which environment each package has: the user installed one. */
export const reloadEnvironments = () =>
	act('package', async () => {
		await again(await api.post('/packages/reload'));
		return true;
	});
