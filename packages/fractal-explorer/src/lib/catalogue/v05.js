// The catalogue of a dataset in OME-Zarr 0.5: the only module that knows how 0.5
// lists its nodes. It walks the metadata from `fractal_dataset.json` (or from one
// plate, well or image) down to the tables, and gives the rest of the page records
// in the shape of the node records of the specification (docs/node.md of
// fractal-v3-spec): path, type, name, parent, and the Fractal block.
//
// - The dataset: `fractal_dataset.json`, `{"fractal": {type, name, ome_zarr_version,
//   nodes: [{type, name, path: {type, format, href}}]}}`.
// - A plate, a well, an image: `<path>/zarr.json`, the OME-Zarr metadata under
//   `attributes.ome`, and the Fractal block beside it under `attributes.fractal`.
// - The labels of an image: `<image>/labels/zarr.json`, `attributes.ome.labels`.
// - The tables of a node: `<node>/tables/zarr.json`, `attributes.tables`; each table
//   is a group with its own attributes and Fractal block.
//
// It reads JSON only: no array, no Parquet footer. Data that Fractal did not write
// (no `fractal_dataset.json`, no Fractal block, another OME-Zarr version) is an error
// with a text, not a case to handle.

import { freshness } from './fresh.js';
import { ReadError, readJson } from './http.js';
import { limit } from './limit.js';
import { describeTable } from './tables.js';
import { normalPath } from '../fragment.js';

export const DATASET_DOCUMENT = 'fractal_dataset.json';
export const VERSION = '0.5';

/**
 * @typedef {object} NodeRecord
 * @property {string} path    relative to the dataset; '' for the dataset
 * @property {string} type    the role for a 0.5 node: plate, well, image, label, table
 * @property {string} name
 * @property {string | null} parent the path of the parent, or null at the top
 * @property {Record<string, any> | null} fractal the Fractal block
 * @property {Task} task      the task that wrote the node, from its provenance
 */

/**
 * @typedef {object} Task
 * @property {string} label       `package name` for the page, or '' with no provenance
 * @property {string} package
 * @property {string} name
 * @property {string} version
 * @property {Record<string, any>} parameters
 * @property {string | null} scan the id of the scan, for a node of a probe
 */

/** What the provenance of a Fractal block says of the task that wrote the node. */
export function taskOf(block) {
	const provenance = block?.provenance;
	const task = provenance?.task ?? {};
	const name = typeof task.name === 'string' ? task.name : '';
	const pack = typeof task.package === 'string' ? task.package : '';
	return {
		label: [pack, name].filter(Boolean).join(' '),
		package: pack,
		name,
		version: typeof task.version === 'string' ? task.version : '',
		parameters: provenance?.parameters && typeof provenance.parameters === 'object' ? provenance.parameters : {},
		scan: typeof provenance?.scan === 'string' ? provenance.scan : null
	};
}

/** The record of a node from its path, its parent and its Fractal block. */
function record(path, parent, block, type = block?.role) {
	return { path, type, name: path.split('/').at(-1) ?? '', parent, fractal: block ?? null, task: taskOf(block) };
}

const join = (...parts) => normalPath(parts.filter((part) => part !== '' && part != null).join('/'));

/** The Fractal block of a node, which must be there and have the role asked for. */
export function blockOf(path, document, roles) {
	const block = document?.attributes?.fractal;
	if (!block || typeof block !== 'object') {
		throw new ReadError(
			`${path} has no Fractal block (the key "fractal" in the attributes of its zarr.json). ` +
				'The explorer reads only data that Fractal v3 wrote.'
		);
	}
	if (!roles.includes(block.role)) {
		throw new ReadError(`${path} is a ${block.role ?? 'node with no role'}, not a ${roles.join(' or ')}.`);
	}
	return block;
}

/** The OME-Zarr metadata of a node, which must be of version 0.5. */
export function omeOf(path, document) {
	if (document?.zarr_format !== 3) {
		throw new ReadError(`${path} is not a Zarr v3 group: the explorer reads OME-Zarr ${VERSION} only.`);
	}
	const ome = document.attributes?.ome;
	if (!ome || typeof ome !== 'object') throw new ReadError(`${path} has no OME-Zarr metadata (the key "ome").`);
	if (ome.version !== VERSION) {
		throw new ReadError(`${path} is OME-Zarr ${ome.version ?? 'of no version'}: the explorer reads ${VERSION} only.`);
	}
	return ome;
}

/** The nodes at the root of a dataset document, as `{type, name, path}`. */
export function datasetEntries(document) {
	const block = document?.fractal;
	if (!block || typeof block !== 'object') {
		throw new ReadError(`${DATASET_DOCUMENT} has no key "fractal": it is not the document of a Fractal dataset.`);
	}
	if (block.ome_zarr_version !== VERSION) {
		throw new ReadError(
			`The dataset is OME-Zarr ${block.ome_zarr_version ?? 'of no version'}: the explorer reads ${VERSION} only.`
		);
	}
	const nodes = Array.isArray(block.nodes) ? block.nodes : [];
	return {
		name: typeof block.name === 'string' ? block.name : '',
		version: block.ome_zarr_version,
		nodes: nodes.map((entry) => {
			if (entry?.path?.format !== 'relative' || typeof entry.path.href !== 'string') {
				throw new ReadError(`${DATASET_DOCUMENT}: the entry ${JSON.stringify(entry?.name)} has no relative path.`);
			}
			return { type: String(entry.type), name: String(entry.name ?? ''), path: normalPath(entry.path.href) };
		})
	};
}

/** The wells of a plate's metadata, with the names of their row and column. */
export function plateWells(path, ome) {
	const plate = ome.plate;
	if (!plate || !Array.isArray(plate.wells)) throw new ReadError(`${path} is not a plate: its metadata lists no wells.`);
	const rows = (plate.rows ?? []).map((row) => String(row.name));
	const columns = (plate.columns ?? []).map((column) => String(column.name));
	return {
		name: typeof plate.name === 'string' ? plate.name : '',
		rows,
		columns,
		wells: plate.wells.map((well) => ({
			path: normalPath(well.path),
			row: rows[well.rowIndex] ?? String(well.path).split('/')[0],
			column: columns[well.columnIndex] ?? String(well.path).split('/')[1]
		}))
	};
}

/** The paths of the images of a well's metadata, relative to the well. */
export function wellImages(path, ome) {
	const well = ome.well;
	if (!well || !Array.isArray(well.images)) throw new ReadError(`${path} is not a well: its metadata lists no images.`);
	return well.images.map((image) => normalPath(image.path));
}

/** The names that the group `labels` or `tables` of a node lists, or [] with no group. */
export function listedNames(document, key) {
	if (document === null) return [];
	const attributes = document.attributes ?? {};
	const names = key === 'labels' ? attributes.ome?.labels : attributes.tables;
	return Array.isArray(names) ? names.map(String) : [];
}

/**
 * @typedef {NodeRecord & import('./tables.js').TableKind & { level: string, attributes: Record<string, any>, fresh?: import('./fresh.js').Freshness | null }} TableRecord
 * @typedef {NodeRecord & { plate: string, rows: string[], columns: string[], wells: string[] }} PlateRecord
 * @typedef {NodeRecord & { row: string, column: string, images: string[] }} WellRecord
 * @typedef {NodeRecord & { labels: string[], axes: string[] }} ImageRecord
 *
 * @typedef {object} Catalogue
 * @property {string} source
 * @property {string} node          the node that was opened; '' for the dataset
 * @property {{ name: string, version: string } | null} dataset
 * @property {PlateRecord[]} plates
 * @property {WellRecord[]} wells
 * @property {ImageRecord[]} images
 * @property {TableRecord[]} tables
 * @property {number} reads         the documents read
 */

/**
 * The catalogue of a dataset, or of one plate, well or image of it.
 *
 * @param {{ source: string, node?: string, fetch?: typeof fetch, signal?: AbortSignal,
 *   concurrency?: number, onProgress?: (reads: number) => void }} options
 * @returns {Promise<Catalogue>}
 */
export async function openCatalogue({ source, node = '', fetch, signal, concurrency = 8, onProgress }) {
	if (!source) throw new ReadError('No data URL: give the URL of a Fractal dataset.');
	const run = limit(concurrency);
	/** @type {Catalogue} */
	const found = { source, node: normalPath(node), dataset: null, plates: [], wells: [], images: [], tables: [], reads: 0 };
	const read = (path, optional = false) =>
		run(async () => {
			const document = await readJson(source, path, { optional, fetch, signal });
			found.reads++;
			onProgress?.(found.reads);
			return document;
		});
	const group = (path, optional = false) => read(join(path, 'zarr.json'), optional);

	async function tablesOf(holder, level) {
		const names = listedNames(await group(join(holder, 'tables'), true), 'tables');
		await Promise.all(
			names.map(async (name) => {
				const path = join(holder, 'tables', name);
				const document = await group(path);
				const block = blockOf(path, document, ['table']);
				const attributes = document.attributes ?? {};
				found.tables.push({ ...record(path, holder, block), level, attributes, ...describeTable(attributes, level) });
			})
		);
	}

	async function image(path, parent, document = null) {
		document ??= await group(path);
		const block = blockOf(path, document, ['image']);
		const ome = omeOf(path, document);
		if (!Array.isArray(ome.multiscales)) throw new ReadError(`${path} is not an image: it has no multiscales.`);
		const [labels] = await Promise.all([group(join(path, 'labels'), true), tablesOf(path, 'image')]);
		const axes = (ome.multiscales[0]?.axes ?? []).map((axis) => String(axis?.name ?? axis));
		found.images.push({ ...record(path, parent, block), labels: listedNames(labels, 'labels'), axes });
	}

	async function well(path, parent, place = null, document = null) {
		document ??= await group(path);
		const block = blockOf(path, document, ['well']);
		const images = wellImages(path, omeOf(path, document)).map((one) => join(path, one));
		const [row, column] = place ? [place.row, place.column] : path.split('/').slice(-2);
		found.wells.push({ ...record(path, parent, block), row, column, images });
		await Promise.all([...images.map((one) => image(one, path)), tablesOf(path, 'well')]);
	}

	async function plate(path, parent, document = null) {
		document ??= await group(path);
		const block = blockOf(path, document, ['plate']);
		const layout = plateWells(path, omeOf(path, document));
		const wells = layout.wells.map((one) => ({ ...one, path: join(path, one.path) }));
		found.plates.push({
			...record(path, parent, block),
			plate: layout.name,
			rows: layout.rows,
			columns: layout.columns,
			wells: wells.map((one) => one.path)
		});
		await Promise.all([...wells.map((one) => well(one.path, path, one)), tablesOf(path, 'plate')]);
	}

	if (found.node === '') {
		const entries = datasetEntries(await read(DATASET_DOCUMENT));
		found.dataset = { name: entries.name, version: entries.version };
		await Promise.all(
			entries.nodes.map((entry) => {
				if (entry.type === 'plate') return plate(entry.path, '');
				if (entry.type === 'image') return image(entry.path, '');
				throw new ReadError(`${DATASET_DOCUMENT} lists ${entry.path} as a ${entry.type}: a 0.5 dataset holds plates and images.`);
			})
		);
	} else {
		const path = found.node;
		const document = await group(path);
		const role = blockOf(path, document, ['plate', 'well', 'image']).role;
		const parent = path.split('/').slice(0, -1).join('/') || null;
		if (role === 'plate') await plate(path, parent, document);
		else if (role === 'well') await well(path, parent, null, document);
		else await image(path, parent, document);
	}

	const byPath = (a, b) => a.path.localeCompare(b.path, undefined, { numeric: true });
	for (const list of [found.plates, found.wells, found.images, found.tables]) list.sort(byPath);
	// A table made from other tables: is it still their join? (fresh.js)
	for (const table of found.tables) table.fresh = freshness(table, found);
	return found;
}
