// The state of the page itself: the dataset on it, the tab, the request that it
// waits for and the last error.
export const page = $state({
	ready: false,
	name: null, // the dataset on the page
	missing: null, // the name that the page asked for, when the server has no such dataset
	tab: 'workflow',
	busy: null, // what holds the dataset on the server
	error: null,
	working: null // the request that the page waits for
});

export const path = (rest = '') => `/datasets/${encodeURIComponent(page.name)}${rest}`;

export function fail(error) {
	page.error = error?.message || String(error);
}

/** Run a request of the user: one at a time, with its error on the page. */
export async function act(what, work) {
	page.working = what;
	page.error = null;
	try {
		return await work();
	} catch (error) {
		fail(error);
	} finally {
		page.working = null;
	}
}
