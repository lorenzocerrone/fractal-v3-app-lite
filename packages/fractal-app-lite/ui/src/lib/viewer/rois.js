// The regions of a ROI table, as ngio writes them (the ngio table specification, v1),
// in the three formats of a table that the pages read: AnnData on Zarr v3, ngio's
// default, Parquet and CSV. The attribute `backend` of the table says which.
//
// What ngio writes, and the task `segment` of the example tasks too:
// - A table is a group with `type` (`roi_table`, `masking_roi_table`, ...) and, for
//   a masking ROI table, `region: { path: "../labels/<name>" }` in its attributes.
// - In AnnData (`backend` is `anndata`, `anndata_v1` or absent): `X` is a 2D array of
//   floats; the names of its columns are in `var/_index`, the names of its rows are
//   the index of `obs` (`label`, `FieldIndex`). Both indexes are groups of encoding
//   `nullable-string-array`, with `values` and `mask`. A plain array, or a
//   `nullable-integer`, is read the same way. Read with zarrita 0.7, which decodes
//   the Zarr v3 type `string`; vizarr holds an older zarrita of its own, which does not.
// - In Parquet (`parquet`) and in CSV (`csv`): one file in the group, `table.parquet`
//   or `table.csv`, with the index as a column of its own, named by `index_key`. The
//   converter writes its tables of fields of view in CSV. The file is read whole,
//   through the store: a ROI table is small. Parquet with hyparquet, CSV with the
//   reader of the preview.
//
// From `packages/fractal-roi-viewer/src/rois.ts`, which tests it on a table that
// ngio wrote; `rois.test.js` tests this one on the same tables in the three formats.
import * as zarr from 'zarrita';
import { parquetReadObjects } from 'hyparquet';
import { tableOf } from '../preview/csv.js';

export const ROI_TABLE_TYPES = ['roi_table', 'masking_roi_table'];

/** The location of a node at an address over HTTP. */
export const locate = (url) => zarr.root(new zarr.FetchStore(url.replace(/\/+$/, '')));

function regionOf(attrs) {
	const region = attrs.region;
	if (typeof region === 'string') return region;
	return typeof region?.path === 'string' ? region.path : null;
}

/** The values of a 1D node, as plain values; a masked entry is null. */
async function readColumn(location) {
	const node = await zarr.open.v3(location);
	if (node instanceof zarr.Array) return plain(await zarr.get(node));
	const kind = node.attrs['encoding-type'];
	if (typeof kind !== 'string' || !kind.startsWith('nullable-')) {
		throw new Error(`${location.path}: a group of encoding ${JSON.stringify(kind)}, not a column`);
	}
	const values = plain(await zarr.get(await zarr.open.v3(node.resolve('values'), { kind: 'array' })));
	let mask = [];
	try {
		mask = plain(await zarr.get(await zarr.open.v3(node.resolve('mask'), { kind: 'array' })));
	} catch (error) {
		if (!(error instanceof zarr.NotFoundError)) throw error;
	}
	return values.map((value, at) => (mask[at] ? null : value));
}

const plain = (chunk) => Array.from(chunk.data, (value) => (typeof value === 'bigint' ? Number(value) : value));

const FORMATS = { json: 'JSON', experimental_json_v1: 'JSON' };

/**
 * The rows of a table in AnnData, as the rows of the two other formats:
 * `{ indexName, names, column }`. `names`: the names of the rows. `column(name)`: the
 * values of a column, or null when the table has no such column.
 */
async function annDataRows(table, name) {
	const obs = await zarr.open.v3(table.resolve('obs'), { kind: 'group' });
	const indexName = obs.attrs._index ?? table.attrs.index_key ?? '_index';
	const [names, columnNames, X] = await Promise.all([
		readColumn(obs.resolve(indexName)),
		readColumn(table.resolve('var/_index')),
		zarr.open.v3(table.resolve('X'), { kind: 'array' }).then((array) => zarr.get(array))
	]);
	if (X.shape.length !== 2) throw new Error(`${name}: X has ${X.shape.length} dimensions, not 2`);
	const [rows, columns] = X.shape;
	if (columns !== columnNames.length || rows !== names.length) {
		throw new Error(`${name}: X is ${rows}x${columns}, its indexes ${names.length} and ${columnNames.length}`);
	}
	const [rowStride, columnStride] = X.stride;
	return {
		indexName,
		names,
		column(wanted) {
			const at = columnNames.indexOf(wanted);
			return at < 0 ? null : names.map((_, row) => Number(X.data[row * rowStride + at * columnStride]));
		}
	};
}

/** The bytes of a file of the group of a table, read whole through the store. */
async function fileOf(table, name, file) {
	const bytes = await table.store.get(table.resolve(file).path);
	if (!bytes) throw new Error(`${name}: no file ${file} in the table`);
	return bytes;
}

/** The name of the index of a table in a file: `index_key`, or what ngio gives its type. */
const indexKeyOf = (attrs) =>
	typeof attrs.index_key === 'string' ? attrs.index_key : attrs.type === 'masking_roi_table' ? 'label' : 'FieldIndex';

const missing = (value) => value === null || value === undefined || value === '';

/** The rows of records, one for each row of a file, by the names of its columns. */
function recordRows(records, columns, indexName) {
	const has = columns.includes(indexName);
	return {
		indexName,
		names: records.map((row) => {
			const value = has ? row[indexName] : null;
			if (missing(value)) return null;
			return typeof value === 'bigint' ? Number(value) : value;
		}),
		column: (wanted) => (columns.includes(wanted) ? records.map((row) => (missing(row[wanted]) ? null : Number(row[wanted]))) : null)
	};
}

/** The rows of a table in Parquet: the file `table.parquet`, with hyparquet. */
async function parquetRows(table, name) {
	const bytes = await fileOf(table, name, 'table.parquet');
	const file = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
	const records = await parquetReadObjects({ file });
	// A table of no row names no column in its records: its regions are none.
	return recordRows(records, Object.keys(records[0] ?? {}), indexKeyOf(table.attrs));
}

/** The rows of a table in CSV: the file `table.csv`. */
async function csvRows(table, name) {
	const text = new TextDecoder().decode(await fileOf(table, name, 'table.csv'));
	const { columns, rows } = tableOf(text);
	const names = columns.map((one) => one.name);
	const records = rows.map((row) => Object.fromEntries(names.map((one, at) => [one, row[at]])));
	return recordRows(records, names, indexKeyOf(table.attrs));
}

/** The rows of a table by its `backend`; a table with none is in AnnData, as for ngio. */
function rowsOf(table, name) {
	const backend = table.attrs.backend;
	if (backend === undefined || backend === null || backend === 'anndata' || backend === 'anndata_v1') return annDataRows(table, name);
	if (backend === 'parquet' || backend === 'experimental_parquet_v1') return parquetRows(table, name);
	if (backend === 'csv' || backend === 'experimental_csv_v1') return csvRows(table, name);
	throw new Error(`${name} is in ${FORMATS[backend] ?? String(backend)}: the viewer reads ROI tables in AnnData, in Parquet and in CSV`);
}

/**
 * The regions of the table `name` of an image, in micrometres from the origin of the
 * image: `{ name, type, region, indexName, regions: [{ name, x, y, lenX, lenY, z, lenZ }] }`.
 * A table that is no ROI table is refused, with a message that says what it is.
 */
export async function readRoiTable(image, name) {
	let table;
	try {
		table = await zarr.open.v3(image.resolve(`tables/${name}`), { kind: 'group' });
	} catch (error) {
		if (error instanceof zarr.NotFoundError) throw new Error(`The image has no table ${name}`);
		throw error;
	}
	const type = table.attrs.type;
	if (!ROI_TABLE_TYPES.includes(type)) {
		throw new Error(`${name} is ${type ? `a ${type}` : 'a table with no type'}, not a ROI table`);
	}
	const rows = await rowsOf(table, name);
	const column = (wanted, required) => {
		const values = rows.column(wanted);
		if (!values && required) throw new Error(`${name}: no column ${wanted}`);
		return (row) => (values ? values[row] : null);
	};
	const [x, y, lenX, lenY] = ['x', 'y', 'len_x', 'len_y'].map((one) => column(`${one}_micrometer`, true));
	const [z, lenZ] = ['z', 'len_z'].map((one) => column(`${one}_micrometer`, false));
	const regions = rows.names.map((row, at) => ({
		name: row === null ? `#${at}` : String(row),
		x: x(at),
		y: y(at),
		lenX: lenX(at),
		lenY: lenY(at),
		z: z(at),
		lenZ: lenZ(at)
	}));
	return { name, type, region: regionOf(table.attrs), indexName: rows.indexName, regions };
}
