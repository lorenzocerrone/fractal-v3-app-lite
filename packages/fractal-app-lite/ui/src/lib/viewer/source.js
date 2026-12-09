// How the viewer reads a dataset: the groups and the arrays of its nodes, with
// zarrita, over HTTP from the server of the files that the runner started.
import * as zarr from 'zarrita';
import { axesOf, imageOf, quoted, zarrOf } from './planes.js';

/**
 * The store that zarrita reads from: one address for each key, with each part of
 * the path quoted. A file that is not there is `undefined`: zarrita takes it for a
 * chunk that was never written, or says that the node is not found.
 */
class Files {
	constructor(base) {
		this.base = base;
	}

	async #read(key, init) {
		const response = await fetch(`${this.base}${quoted(key)}`, { cache: 'no-store', ...init });
		if (response.status === 404) return undefined;
		if (!response.ok) throw new Error(`the server of the files answered ${response.status} for ${key}`);
		return new Uint8Array(await response.arrayBuffer());
	}

	get(key, options = {}) {
		return this.#read(key, options);
	}

	getRange(key, range, options = {}) {
		const bytes =
			'suffixLength' in range ? `bytes=-${range.suffixLength}` : `bytes=${range.offset}-${range.offset + range.length - 1}`;
		return this.#read(key, { ...options, headers: { ...options.headers, Range: bytes } });
	}
}

const MOST_KEPT = 400; // the groups and arrays that the page keeps open
let last = null; // the source of the last address: the page shows one dataset

/**
 * The files of a dataset, as the application answered: `{url, ome_zarr_version}`.
 * The version says which metadata files to ask for, so no request is a guess.
 */
export function sourceOf(files) {
	if (last?.url !== files.url) {
		const version = zarrOf(files.ome_zarr_version);
		last = {
			url: files.url,
			root: zarr.root(new Files(files.url)),
			open: version === 3 ? zarr.open.v3 : version === 2 ? zarr.open.v2 : zarr.open,
			kept: new Map()
		};
	}
	return last;
}

// What was opened, by a key that holds the stamp of the data: a change of plane
// reads no metadata again, and new data is read again. A read that failed is not kept.
function keep(source, key, work) {
	if (!source.kept.has(key)) {
		if (source.kept.size >= MOST_KEPT) source.kept.clear();
		const found = work();
		found.catch(() => source.kept.get(key) === found && source.kept.delete(key));
		source.kept.set(key, found);
	}
	return source.kept.get(key);
}

/** The group of a node. */
export const groupOf = (source, path, stamp = '') =>
	keep(source, `group ${path} ${stamp}`, () => source.open(source.root.resolve(quoted(path)), { kind: 'group' }));

/**
 * The image of a node: its axes, its channels, and each level of its pyramid as an
 * array with its real shape, the finest first.
 */
export const describe = (source, path, stamp = '') =>
	keep(source, `image ${path} ${stamp}`, async () => {
		const group = await groupOf(source, path, stamp);
		const levels = (group.attrs?.ome ?? group.attrs)?.multiscales?.[0]?.datasets ?? [];
		const arrays = await Promise.all(
			levels.map((one) => source.open(group.resolve(quoted(String(one.path))), { kind: 'array' }))
		);
		const found = imageOf(group.attrs, arrays[0]?.shape.length ?? 0);
		return { ...found, axes: axesOf(found.multiscale), arrays, shapes: arrays.map((one) => one.shape) };
	});

/** One plane of an array: `{data, shape}`, with a number for each axis but y and x. */
export const plane = (array, where) => zarr.get(array, where);
