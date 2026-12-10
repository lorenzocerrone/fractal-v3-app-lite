// What the catalogue reads, over HTTP: JSON documents at `<base URL>/<path>`. The base
// URL of the data service holds its token as a segment of the path, so a file is the
// base URL, a `/`, and the path in the dataset.

export class ReadError extends Error {
	/** @param {string} message @param {{ url?: string, status?: number }} [about] */
	constructor(message, about = {}) {
		super(message);
		this.name = 'ReadError';
		this.url = about.url;
		this.status = about.status;
	}
}

/** The URL of a file of the dataset: the base URL, then each part of the path, encoded. */
export function fileUrl(base, path) {
	const root = String(base).replace(/\/+$/, '');
	const parts = String(path)
		.split('/')
		.filter((part) => part !== '' && part !== '.');
	if (parts.includes('..')) throw new ReadError(`The path "${path}" leaves the dataset.`);
	return [root, ...parts.map(encodeURIComponent)].join('/');
}

/** The text that says what to do when the data cannot be reached at all. */
export function unreachable(base) {
	return (
		`The data at ${base} cannot be reached. Either the address is wrong, or its ` +
		'server does not allow this page (CORS), or it has stopped: the data service of ' +
		'the Fractal app stops after 15 minutes with no request. If you came from the app, ' +
		'open the explorer again from there.'
	);
}

/**
 * The JSON document at `<base>/<path>`. With `optional`, a missing file (404) is null;
 * else it is an error. Any other failure is an error with a text for the user.
 *
 * @param {string} base
 * @param {string} path
 * @param {{ optional?: boolean, fetch?: typeof fetch, signal?: AbortSignal }} [options]
 */
export async function readJson(base, path, { optional = false, fetch = globalThis.fetch, signal } = {}) {
	const url = fileUrl(base, path);
	let answer;
	try {
		answer = await fetch(url, { signal });
	} catch (error) {
		if (signal?.aborted) throw error;
		throw new ReadError(unreachable(base), { url });
	}
	if (answer.status === 404) {
		if (optional) return null;
		throw new ReadError(`${path} is not in the dataset (404 at ${url}).`, { url, status: 404 });
	}
	if (!answer.ok) {
		const why = answer.status === 403 || answer.status === 401 ? ': the token may be wrong or old' : '';
		throw new ReadError(`${path}: the server answered ${answer.status}${why}.`, { url, status: answer.status });
	}
	try {
		return await answer.json();
	} catch {
		throw new ReadError(`${path} is not a JSON document.`, { url, status: answer.status });
	}
}

/**
 * The attributes of the Zarr group at `<base>/<path>`, whatever its Zarr format: those
 * of its `zarr.json` (format 3), else its `.zattrs` (format 2); null when neither is
 * there. The OME metadata is under `ome` in the first and at the top in the second.
 *
 * @param {string} base
 * @param {string} path
 * @param {{ fetch?: typeof fetch, signal?: AbortSignal }} [options]
 */
export async function readAttributes(base, path, options = {}) {
	const group = await readJson(base, `${path}/zarr.json`, { ...options, optional: true });
	if (group) return group.attributes ?? {};
	return readJson(base, `${path}/.zattrs`, { ...options, optional: true });
}
