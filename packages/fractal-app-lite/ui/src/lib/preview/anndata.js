// The first rows of a table in AnnData (ngio's backend `anndata`, its default: the
// group of the table holds `X`, `obs` and `var`), read with zarrita in Zarr v3 or v2.
// A reader of this page, after the one of the explorer
// (`packages/explorer-core/src/lib/tables/anndata.js`), which reads whole columns and
// is in a package that the page does not load. This one reads the first rows only:
// a slice of each array, so the chunks that hold the start of the columns in view.
//
// - The columns of floats are one 2D array `X`; their names are `var/_index`.
// - The index (`obs/<_index>`) and the other columns of `obs` (`column-order`: the
//   integers and the texts of a table of ngio) are elements of their own: an array,
//   a nullable array (a group with `values` and `mask`, the mask true where a value
//   is missing) or a categorical (a group with `codes` and `categories`).
import * as zarr from 'zarrita';

/** The values of a chunk of zarrita as an array: texts and booleans too. */
function plain(data) {
	if (Array.isArray(data)) return data;
	if (ArrayBuffer.isView(data)) return Array.from(data);
	if (data && typeof data.get === 'function') return Array.from({ length: data.length }, (_, at) => data.get(at));
	return Array.from(data);
}

const isText = (dtype) => dtype === 'string' || dtype === 'v2:object' || String(dtype).startsWith('v2:U');

/** The first `count` values of a 1D array. zarrita cannot read an empty one. */
async function start(array, count) {
	const end = Math.min(count, array.shape[0] ?? 0);
	if (end <= 0) return [];
	return plain((await zarr.get(array, [zarr.slice(0, end)])).data);
}

/** The whole of a 1D array: the names of the columns, the categories of a column. */
const whole = (array) => start(array, Infinity);

/** Whether an element of `obs` holds numbers, from its metadata alone. */
function numericOf(node) {
	if (node instanceof zarr.Array) return !isText(node.dtype) && node.dtype !== 'bool';
	const encoding = node.attrs?.['encoding-type'];
	return encoding === 'nullable-integer';
}

/** The first `count` values of an element of `obs`; a missing value is null. */
async function startOf(node, location, open, count) {
	if (node instanceof zarr.Array) return start(node, count);
	const encoding = node.attrs?.['encoding-type'];
	const array = (name) => open(location.resolve(name), { kind: 'array' });
	if (encoding === 'categorical') {
		const [codes, categories] = await Promise.all([array('codes').then((one) => start(one, count)), array('categories').then(whole)]);
		return codes.map((code) => (code < 0 ? null : categories[Number(code)]));
	}
	if (String(encoding).startsWith('nullable-')) {
		const [values, mask] = await Promise.all([array('values'), array('mask')].map((one) => one.then((found) => start(found, count))));
		return values.map((value, at) => (mask[at] ? null : value));
	}
	throw new Error(`the encoding ${encoding} of ${location.path} is not read`);
}

/**
 * A table in AnnData: its count of rows, its columns and `read(keys)`, the first
 * `count` rows of some columns as records by their keys, as the two other readers
 * of `read.js` answer. The columns: the index, the columns of `obs`, the columns of
 * `X`. `key` tells a column, since a name of `obs` can be a name of `X` too.
 *
 * `table`: the location of the group of the table. `open`: `zarr.open.v3` or
 * `zarr.open.v2`. `attrs`: the attributes of the group, for the type of the index.
 */
export async function openAnnData(table, open, attrs = {}, count = 6) {
	const obs = await open(table.resolve('obs'), { kind: 'group' });
	const indexName = typeof obs.attrs._index === 'string' ? obs.attrs._index : '_index';
	const order = Array.isArray(obs.attrs['column-order']) ? obs.attrs['column-order'].map(String) : [];
	const [X, names, index, ...elements] = await Promise.all([
		open(table.resolve('X'), { kind: 'array' }),
		open(table.resolve('var/_index')).then((node) => startOf(node, table.resolve('var/_index'), open, Infinity)),
		...[indexName, ...order].map((name) => open(table.resolve(`obs/${name}`)))
	]);
	const [rows, features = 0] = X.shape;
	// ngio writes the index as text, and says in `index_type` when it holds integers.
	const columns = [
		{ key: 'index', name: indexName, numeric: attrs.index_type === 'int' || numericOf(index) },
		...order.map((name, at) => ({ key: `obs/${name}`, name, numeric: numericOf(elements[at]) })),
		...names.slice(0, features).map((name, at) => ({ key: `X/${at}`, name: String(name ?? ''), numeric: true }))
	];
	const nodes = new Map([['index', [index, indexName]], ...order.map((name, at) => [`obs/${name}`, [elements[at], name]])]);
	const shown = Math.min(count, rows);
	// A column is read one time: a change of the columns in view reads the new ones.
	const read = new Map();
	const column = (key) => {
		if (!read.has(key)) {
			const found = nodes.get(key);
			if (found) read.set(key, startOf(found[0], table.resolve(`obs/${found[1]}`), open, shown));
			else {
				const at = Number(key.slice(2));
				read.set(key, shown ? zarr.get(X, [zarr.slice(0, shown), zarr.slice(at, at + 1)]).then((chunk) => plain(chunk.data)) : []);
			}
			read.get(key).catch(() => read.delete(key));
		}
		return read.get(key);
	};
	return {
		rows,
		columns,
		async read(keys) {
			const values = await Promise.all(keys.map(column));
			return Array.from({ length: shown }, (_, row) => Object.fromEntries(keys.map((key, at) => [key, values[at][row] ?? null])));
		}
	};
}
