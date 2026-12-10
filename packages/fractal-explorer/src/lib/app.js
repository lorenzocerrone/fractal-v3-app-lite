// The explorer in the Fractal app: the app serves this page under `/explorer/`, and
// opens it with `#app=<dataset>` in place of `#source=`. The page then asks the app
// itself where the files of the dataset are, as the vizarr window of the app does: the
// data service of a dataset stops after 15 minutes with no request, and starts again
// at a new address with a new token. So the address is never in the link: a link of
// the explorer in the app (Share link) opens the same view after the data service, or
// the app, started again.
//
// The only module that knows the API of the app.

/** A request to the data service at least this often keeps it alive (it ends at 15 min). */
export const KEEP = 4 * 60_000;

// The token of this start of the app, for each way of fetching (one in the page).
const tokens = new WeakMap();

async function session(fetch, fresh) {
	if (!tokens.has(fetch) || fresh) {
		const answer = await fetch('/api/session', { cache: 'no-store' });
		if (!answer.ok) throw new Error(`The Fractal app does not answer (${answer.status}): open the explorer again from the app.`);
		tokens.set(fetch, (await answer.json()).token);
	}
	return tokens.get(fetch);
}

/**
 * The address of the files of a dataset of the app: it starts the data service of the
 * dataset, for the origin of this page.
 *
 * @param {string} dataset the name of the dataset in the app
 * @returns {Promise<string>}
 */
export async function askFiles(dataset, { fetch = globalThis.fetch } = {}) {
	let answer = null;
	// A token of an earlier start of the app is refused: ask for the new one, once.
	for (const fresh of [false, true]) {
		const given = await session(fetch, fresh);
		answer = await fetch(`/api/datasets/${encodeURIComponent(dataset)}/files`, {
			method: 'POST',
			headers: { 'x-fractal-token': given, 'content-type': 'application/json' },
			body: '{}'
		});
		if (answer.status !== 401) break;
	}
	if (!answer.ok) {
		const detail = await answer
			.json()
			.then((body) => body.detail)
			.catch(() => '');
		throw new Error(`The app gives no address of the files of ${dataset}: ${detail || answer.status}`);
	}
	return String((await answer.json()).url).replace(/\/+$/, '');
}

/** Whether the data service at `url` still answers. */
export const alive = (url, { fetch = globalThis.fetch } = {}) =>
	fetch(`${url}/fractal_dataset.json`, { method: 'HEAD', cache: 'no-store' }).then(
		(answer) => answer.ok,
		() => false
	);

/**
 * The vizarr window of the app on an image, with the regions of a ROI table over it
 * (`ui/src/lib/viewer/window.js` of the app).
 */
export const viewerAddress = (dataset, image, table) =>
	`/view/${encodeURIComponent(dataset)}?${new URLSearchParams({ node: image, table })}`;

/** The name of the window of the vizarr viewer of the app: the next table opens in it. */
export const VIEWER_WINDOW = 'fractal-viewer';

/**
 * The link of a ROI table to the vizarr window of the app on its image, the same window
 * each time (a `RoiViewer` of explorer-core, TableCatalogue.jsx).
 */
export const vizarrRoiViewer = (dataset) => ({
	href: (source, table) => viewerAddress(dataset, table.parent, table.name),
	label: 'Open in vizarr',
	name: 'vizarr',
	target: VIEWER_WINDOW
});
