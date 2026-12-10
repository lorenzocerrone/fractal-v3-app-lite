// A table in AnnData, read with zarrita: in Zarr v3 (ngio's default backend in
// OME-Zarr 0.5) or in Zarr v2 (OME-Zarr 0.4: `.zattrs`, `.zarray`, Blosc chunks, the
// text index in `vlen-utf8`). The catalogue knows which (`zarrFormat`), so no request
// is spent to find out. Our own reader: @biongff/anndata-zarr reads neither the
// nullable encodings that ngio writes nor the data type `string` of Zarr v3
// (docs/roi-viewer.md).
//
// - The numeric columns are one 2D array `X`; the names of its columns are
//   `var/_index`. One feature is the slice `X[:, j]`: zarrita reads the chunks of that
//   column only (ngio writes inner chunks of 8 columns).
// - The index (`obs/<_index>`, `label` for a feature table) and the other columns of
//   `obs` (`column-order`) are elements of their own: an array, a string array, a
//   nullable array (a group with `values` and `mask`, the mask true where a value is
//   missing), or a categorical (a group with `codes` and `categories`).
import * as zarr from 'zarrita';
import { ColumnBuilder } from './columns.js';

/** The values of a chunk of zarrita as a plain array-like (strings and booleans too). */
function plain(data) {
	if (ArrayBuffer.isView(data) || Array.isArray(data)) return data;
	if (data && typeof data.get === 'function') return Array.from({ length: data.length }, (_, i) => data.get(i));
	return Array.from(data);
}

const isStringType = (dtype) => dtype === 'string' || dtype === 'v2:object' || String(dtype).startsWith('v2:U');

/** The opener of one Zarr format: `zarr.open.v2` or `zarr.open.v3`. */
const openerOf = (zarrFormat) => (zarrFormat === 2 ? zarr.open.v2 : zarr.open.v3);

async function attributesOf(location, open) {
	const node = await open(location);
	return { node, attributes: node.attrs ?? {} };
}

/** The whole of a 1D array; zarrita cannot read an empty one (a table of no features). */
async function readAll(array) {
	if (array.shape.some((size) => size === 0)) return [];
	return plain((await zarr.get(array)).data);
}

/**
 * An element of `obs`, read whole, as a column of the explorer.
 *
 * @param {zarr.Location<any>} location
 * @param {number} rows
 * @param {'number' | 'text' | null} want the kind asked for; null for the kind of the data
 * @param {typeof zarr.open.v3} open
 */
async function readElement(location, rows, want, open) {
	const { node, attributes } = await attributesOf(location, open);
	const encoding = attributes['encoding-type'];
	if (node instanceof zarr.Array) {
		const values = await readAll(node);
		const kind = want ?? (isStringType(node.dtype) ? 'text' : 'number');
		const builder = new ColumnBuilder(kind, rows);
		builder.put(0, values);
		return builder.done();
	}
	if (encoding === 'categorical') {
		const codes = await readAll(await open(location.resolve('codes'), { kind: 'array' }));
		const categories = await readAll(await open(location.resolve('categories'), { kind: 'array' }));
		const builder = new ColumnBuilder(want ?? 'text', rows);
		builder.put(
			0,
			Array.from(codes, (code) => (code < 0 ? null : categories[code]))
		);
		return builder.done();
	}
	if (String(encoding).startsWith('nullable-')) {
		const valuesArray = await open(location.resolve('values'), { kind: 'array' });
		const values = await readAll(valuesArray);
		const mask = await readAll(await open(location.resolve('mask'), { kind: 'array' }));
		const kind = want ?? (encoding === 'nullable-string-array' ? 'text' : 'number');
		const builder = new ColumnBuilder(kind, rows);
		builder.put(
			0,
			Array.from(values, (value, i) => (mask[i] ? null : value))
		);
		return builder.done();
	}
	throw new Error(`The encoding ${encoding} of ${location.path} is not read.`);
}

/** The kind of an element of `obs` from its metadata alone. */
async function kindOfElement(location, open) {
	const { node, attributes } = await attributesOf(location, open);
	const encoding = attributes['encoding-type'];
	if (node instanceof zarr.Array) return isStringType(node.dtype) ? 'text' : 'number';
	if (encoding === 'categorical' || encoding === 'nullable-string-array') return 'text';
	return 'number';
}

/**
 * @param {string} url the URL of the group of the table
 * @param {{ fetch?: typeof fetch, attributes?: Record<string, any>, zarrFormat?: 2 | 3 }} [options]
 */
export async function openAnnData(url, { fetch, attributes = {}, zarrFormat = 3 } = {}) {
	const open = openerOf(zarrFormat);
	const store = new zarr.FetchStore(url, fetch ? { fetch: (request) => fetch(request) } : undefined);
	const root = zarr.root(store);
	const obs = (await attributesOf(root.resolve('obs'), open)).attributes;
	const indexName = typeof obs._index === 'string' ? obs._index : '_index';
	const order = Array.isArray(obs['column-order']) ? obs['column-order'].map(String) : [];
	const X = await open(root.resolve('X'), { kind: 'array' });
	const [rows, features] = X.shape;
	const featureNames = await readText(root.resolve('var/_index'), features, open);
	// The index of a table with an integer index (`index_type: int`) is a number,
	// though ngio stores it as text.
	const indexKind = attributes.index_type === 'int' ? 'number' : 'text';
	const obsKinds = await Promise.all(order.map((name) => kindOfElement(root.resolve(`obs/${name}`), open)));
	/** @type {import('./columns.js').ColumnInfo[]} */
	const columns = [
		{ name: indexName, kind: indexKind, where: 'obs', index: true },
		...order.map((name, i) => ({ name, kind: obsKinds[i], where: 'obs' })),
		...featureNames.map((name) => ({ name, kind: /** @type {'number'} */ ('number'), where: 'X' }))
	];
	return {
		rows,
		columns,
		/** @param {string[]} names */
		async read(names) {
			const out = {};
			await Promise.all(
				names.map(async (name) => {
					const info = columns.find((column) => column.name === name);
					if (!info) throw new Error(`The table has no column ${name}.`);
					if (info.where === 'X') {
						const j = featureNames.indexOf(name);
						const chunk = await zarr.get(X, [null, zarr.slice(j, j + 1)]);
						const values = plain(chunk.data);
						const builder = new ColumnBuilder('number', rows, values instanceof Float32Array);
						builder.put(0, values);
						out[name] = builder.done();
					} else {
						out[name] = await readElement(root.resolve(`obs/${name}`), rows, info.kind, open);
					}
				})
			);
			return out;
		}
	};
}

/** The values of a text element, in order (the names of the columns of X). */
async function readText(location, rows, open) {
	const column = await readElement(location, rows, 'text', open);
	return Array.from(column.codes, (code) => (code < 0 ? '' : column.labels[code]));
}
