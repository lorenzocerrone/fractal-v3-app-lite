// The regions of a ROI table, as ngio writes them: AnnData on Zarr v3 (the ngio
// table specification, v1). Read with zarrita 0.7, which decodes the Zarr v3 type
// `string`; vizarr holds an older zarrita of its own, which does not.
//
// What ngio writes, and the task `segment` of the example tasks too:
// - A table is a group with `type` (`roi_table`, `masking_roi_table`, ...) and, for
//   a masking ROI table, `region: { path: "../labels/<name>" }` in its attributes.
// - `X` is a 2D array of floats; the names of its columns are in `var/_index`, the
//   names of its rows are the index of `obs` (`label`, `FieldIndex`).
// - Both indexes are groups of encoding `nullable-string-array`, with `values` and
//   `mask`. A plain array, or a `nullable-integer`, is read the same way.
//
// From `packages/fractal-roi-viewer/src/rois.ts`, which tests it on a table that
// ngio wrote.
import * as zarr from 'zarrita';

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
	const obs = await zarr.open.v3(table.resolve('obs'), { kind: 'group' });
	const indexName = obs.attrs._index ?? table.attrs.index_key ?? '_index';
	const [rowNames, columnNames, X] = await Promise.all([
		readColumn(obs.resolve(indexName)),
		readColumn(table.resolve('var/_index')),
		zarr.open.v3(table.resolve('X'), { kind: 'array' }).then((array) => zarr.get(array))
	]);
	if (X.shape.length !== 2) throw new Error(`${name}: X has ${X.shape.length} dimensions, not 2`);
	const [rows, columns] = X.shape;
	if (columns !== columnNames.length || rows !== rowNames.length) {
		throw new Error(`${name}: X is ${rows}x${columns}, its indexes ${rowNames.length} and ${columnNames.length}`);
	}
	const [rowStride, columnStride] = X.stride;
	const column = (wanted, required) => {
		const at = columnNames.indexOf(wanted);
		if (at < 0 && required) throw new Error(`${name}: no column ${wanted}`);
		return (row) => (at < 0 ? null : Number(X.data[row * rowStride + at * columnStride]));
	};
	const [x, y, lenX, lenY] = ['x', 'y', 'len_x', 'len_y'].map((one) => column(`${one}_micrometer`, true));
	const [z, lenZ] = ['z', 'len_z'].map((one) => column(`${one}_micrometer`, false));
	const regions = rowNames.map((row, at) => ({
		name: row === null ? `#${at}` : String(row),
		x: x(at),
		y: y(at),
		lenX: lenX(at),
		lenY: lenY(at),
		z: z(at),
		lenZ: lenZ(at)
	}));
	return { name, type, region: regionOf(table.attrs), indexName, regions };
}
