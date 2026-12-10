// The catalogue of plain OME-Zarr, 0.4 or 0.5: the only module of this app that knows
// how OME-Zarr lists its nodes. It walks the metadata from one plate, well or image down
// to the tables, and gives the records of the core (explorer-core,
// lib/catalogue/catalogue.js), with no Fractal block and no task.
//
// - 0.5 (Zarr v3): `<path>/zarr.json`, the OME-Zarr metadata under `attributes.ome`.
// - 0.4 (Zarr v2): `<path>/.zattrs`, the OME-Zarr metadata at its top.
// - The labels of an image: the group `<image>/labels`, its OME-Zarr `labels`.
// - The tables of a node: the group `<node>/tables`, its attribute `tables` (not under
//   `ome`, in both); each table is a group with its own attributes (ngio's
//   specification, or `fractal_table_version` for the tables of Fractal v2).
//
// The root is read first: a `zarr.json` makes the whole of it Zarr v3, else a
// `.zattrs` makes it Zarr v2. It reads JSON only: no array, no Parquet footer.
import { ReadError, readJson } from 'explorer-core/lib/catalogue/http.js';
import { limit } from 'explorer-core/lib/catalogue/limit.js';
import { plateWells, wellImages } from 'explorer-core/lib/catalogue/ome.js';
import { describeTable } from 'explorer-core/lib/catalogue/tables.js';
import { normalPath } from 'explorer-core/lib/fragment.js';

/** @typedef {import('explorer-core/lib/catalogue/catalogue.js').Catalogue} Catalogue */

/** Plain OME-Zarr says nothing of the task that wrote a node. */
export const CAPABILITIES = Object.freeze({ provenance: false, freshness: false });

const NO_TASK = Object.freeze({ label: '', package: '', name: '', version: '', parameters: Object.freeze({}), scan: null });

const join = (...parts) => normalPath(parts.filter((part) => part !== '' && part != null).join('/'));

/** The record of a node from its path, its parent and its role. */
const record = (path, parent, type) => ({ path, type, name: path.split('/').at(-1) ?? '', parent, fractal: null, task: NO_TASK });

/**
 * The address of the page from the URL of an OME-Zarr: the folder that holds it (the
 * source) and its name (the node). `http://host/data/plate.zarr/` →
 * `{ source: 'http://host/data', node: 'plate.zarr' }`.
 *
 * @param {string} url
 */
export function splitAddress(url) {
	const trimmed = String(url).trim().replace(/\/+$/, '');
	let path;
	try {
		path = new URL(trimmed).pathname;
	} catch {
		path = trimmed;
	}
	// A host alone, or nothing after it: no OME-Zarr named.
	if (!path.replace(/^\/+/, '')) return { source: trimmed, node: '' };
	const at = trimmed.lastIndexOf('/');
	return { source: trimmed.slice(0, at), node: trimmed.slice(at + 1) };
}

/**
 * The version of OME-Zarr of a node, from its metadata.
 *
 * @param {2 | 3} zarrFormat
 * @param {Record<string, any>} ome
 */
export function versionOf(zarrFormat, ome) {
	if (zarrFormat === 3) return String(ome.version ?? '');
	const found = ome.multiscales?.[0]?.version ?? ome.plate?.version ?? ome.well?.version;
	return found ? String(found) : '0.4';
}

/** The role of a node from its OME-Zarr metadata, or ''. */
export function roleOf(ome) {
	if (ome.plate) return 'plate';
	if (ome.well) return 'well';
	if (Array.isArray(ome.multiscales)) return 'image';
	return '';
}

/**
 * The catalogue of one plate, well or image of OME-Zarr 0.4 or 0.5.
 *
 * @param {{ source: string, node?: string, fetch?: typeof fetch, signal?: AbortSignal,
 *   concurrency?: number, onProgress?: (reads: number) => void }} options
 * @returns {Promise<Catalogue & { version: string, zarrFormat: 2 | 3 }>}
 */
export async function openCatalogue({ source, node = '', fetch, signal, concurrency = 8, onProgress }) {
	if (!source) throw new ReadError('No data URL: give the URL of an OME-Zarr plate or image.');
	const root = normalPath(node);
	if (!root) throw new ReadError('Give the URL of an OME-Zarr plate, well or image, not of the folder that holds it.');
	const run = limit(concurrency);
	const found = {
		source,
		node: root,
		dataset: null,
		plates: [],
		wells: [],
		images: [],
		tables: [],
		reads: 0,
		capabilities: CAPABILITIES,
		version: '',
		zarrFormat: /** @type {2 | 3} */ (3)
	};
	const read = (path, optional = false) =>
		run(async () => {
			const document = await readJson(source, path, { optional, fetch, signal });
			found.reads++;
			onProgress?.(found.reads);
			return document;
		});

	// The root says the Zarr format of the whole: zarr.json (v3), else .zattrs (v2).
	let attributes;
	const v3 = await read(join(root, 'zarr.json'), true);
	if (v3) attributes = v3.attributes ?? {};
	else {
		attributes = await read(join(root, '.zattrs'), true);
		if (attributes === null) throw new ReadError(`${root} has no zarr.json and no .zattrs: it is not a Zarr group.`);
		found.zarrFormat = 2;
	}
	const zarrFormat = found.zarrFormat;
	/** The OME-Zarr metadata in the attributes of a group. */
	const omeOf = (attributes) => (zarrFormat === 3 ? (attributes?.ome ?? {}) : (attributes ?? {}));
	/** The attributes of a group; null for a missing optional one. */
	const attributesOf = async (path, optional = false) => {
		if (zarrFormat === 3) {
			const document = await read(join(path, 'zarr.json'), optional);
			return document === null ? null : (document.attributes ?? {});
		}
		const document = await read(join(path, '.zattrs'), optional);
		return document === null ? null : document;
	};

	async function tablesOf(holder, level) {
		const group = await attributesOf(join(holder, 'tables'), true);
		const names = Array.isArray(group?.tables) ? group.tables.map(String) : [];
		await Promise.all(
			names.map(async (name) => {
				const path = join(holder, 'tables', name);
				const own = (await attributesOf(path)) ?? {};
				found.tables.push({ ...record(path, holder, 'table'), level, attributes: own, zarrFormat, ...describeTable(own, level) });
			})
		);
	}

	async function image(path, parent, own = null) {
		const ome = omeOf(own ?? (await attributesOf(path)));
		if (!Array.isArray(ome.multiscales)) throw new ReadError(`${path} is not an image: it has no multiscales.`);
		const [labels] = await Promise.all([attributesOf(join(path, 'labels'), true), tablesOf(path, 'image')]);
		const names = omeOf(labels).labels;
		const axes = (ome.multiscales[0]?.axes ?? []).map((axis) => String(axis?.name ?? axis));
		found.images.push({ ...record(path, parent, 'image'), labels: Array.isArray(names) ? names.map(String) : [], axes });
	}

	async function well(path, parent, place = null, own = null) {
		const ome = omeOf(own ?? (await attributesOf(path)));
		const images = wellImages(path, ome).map((one) => join(path, one));
		const [row, column] = place ? [place.row, place.column] : path.split('/').slice(-2);
		found.wells.push({ ...record(path, parent, 'well'), row, column, images });
		await Promise.all([...images.map((one) => image(one, path)), tablesOf(path, 'well')]);
	}

	async function plate(path, parent, own) {
		const layout = plateWells(path, omeOf(own));
		const wells = layout.wells.map((one) => ({ ...one, path: join(path, one.path) }));
		found.plates.push({
			...record(path, parent, 'plate'),
			plate: layout.name,
			rows: layout.rows,
			columns: layout.columns,
			wells: wells.map((one) => one.path)
		});
		await Promise.all([...wells.map((one) => well(one.path, path, one)), tablesOf(path, 'plate')]);
	}

	const ome = omeOf(attributes);
	found.version = versionOf(zarrFormat, ome);
	if (zarrFormat === 3 && !found.version.startsWith('0.5')) {
		throw new ReadError(`${root} is OME-Zarr ${found.version || 'of no version'} in Zarr v3: the explorer reads 0.5 there.`);
	}
	const parent = root.split('/').slice(0, -1).join('/') || null;
	const role = roleOf(ome);
	if (role === 'plate') await plate(root, parent, attributes);
	else if (role === 'well') await well(root, parent, null, attributes);
	else if (role === 'image') await image(root, parent, attributes);
	else throw new ReadError(`${root} is not an OME-Zarr plate, well or image: its metadata has no plate, well or multiscales.`);

	const byPath = (a, b) => a.path.localeCompare(b.path, undefined, { numeric: true });
	for (const list of [found.plates, found.wells, found.images, found.tables]) list.sort(byPath);
	return found;
}
