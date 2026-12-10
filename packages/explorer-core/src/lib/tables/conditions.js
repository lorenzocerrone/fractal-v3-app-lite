// The conditions of the images (drug, dose, ...), joined on the rows of a feature
// table. They are in a condition table of each image (ngio type `condition_table`, in
// any backend: a converter writes CSV, ngio may write AnnData or Parquet): one line, or more when the well has more than one
// value of a condition, and no key columns, since the image is the place. Each
// condition becomes a text column of the table: the value of the image of each row,
// found by `(row, column, path_in_well)`. Several values of one image are joined in one
// text (`DMSO, drug A`), so that each row has one value. A row of an image with no
// condition table has none.
import { limit } from '../catalogue/limit.js';
import { ColumnBuilder } from './columns.js';
import { readRecords } from './one.js';

/** The key of a place: the row, the number of the column, the path in the well. */
export const placeKey = (row, column, pathInWell) => `${row}\u0000${Number(column)}\u0000${pathInWell}`;

/** The columns of a condition table that say a place, not a condition. */
const PLACE_COLUMNS = new Set(['row', 'column', 'col', 'acquisition', 'path_in_well']);

/**
 * Read the condition tables of the images.
 *
 * @param {string} source
 * @param {(import('./one.js').TableRef & { place: { row: string, column: string, path_in_well: string } })[]} tables
 *   a table with no format is in CSV
 * @param {{ fetch?: typeof fetch, concurrency?: number }} [options]
 * @returns {Promise<{ names: string[], byPlace: Map<string, Record<string, string>>, several: string[] }>}
 */
export async function readConditions(source, tables, { fetch, concurrency = 8 } = {}) {
	const run = limit(concurrency);
	const read = await Promise.all(tables.map((table) => run(async () => ({ table, ...(await readRecords(source, { format: 'CSV', ...table }, fetch)) }))));
	const names = [];
	const byPlace = new Map();
	const several = new Set();
	for (const { table, names: columns, rows } of read) {
		const own = columns.filter((name) => !PLACE_COLUMNS.has(name.toLowerCase()));
		for (const name of own) if (!names.includes(name)) names.push(name);
		const values = {};
		for (const name of own) {
			const found = [...new Set(rows.map((row) => row[name]).filter((value) => value !== null && value !== undefined).map(String))];
			if (found.length > 1) several.add(table.path);
			if (found.length) values[name] = found.join(', ');
		}
		const { row, column, path_in_well } = table.place;
		byPlace.set(placeKey(row, column, path_in_well), values);
	}
	return { names, byPlace, several: [...several] };
}

/**
 * A table with the conditions as more text columns. A condition with the name of a
 * column of the table is `<name> (condition)`.
 *
 * @param {{ rows: number, columns: import('./columns.js').ColumnInfo[], read: (names: string[]) => Promise<Record<string, any>> }} table
 * @param {Awaited<ReturnType<typeof readConditions>>} conditions
 */
export function withConditions(table, conditions) {
	if (!conditions.names.length) return table;
	const taken = new Set(table.columns.map((column) => column.name));
	const named = conditions.names.map((name) => ({ name: taken.has(name) ? `${name} (condition)` : name, of: name }));
	const own = new Map(named.map((one) => [one.name, one.of]));
	// The place of each row, read once: the keys of the places, and for each row the
	// number of its place. Each condition is then a lookup for each place.
	/** @type {Promise<{ places: string[], ids: Int32Array }> | null} */
	let where = null;
	const placesOfRows = () =>
		(where ??= table.read(['row', 'column', 'path_in_well']).then(({ row, column, path_in_well: path }) => {
			const places = [];
			const index = new Map();
			const ids = new Int32Array(table.rows);
			// A number for each row from its codes, and a text key only for each place.
			const paths = path.labels.length + 1;
			const rows = row.labels.length + 1;
			for (let i = 0; i < table.rows; i++) {
				const c = column[i];
				const number = ((Number.isNaN(c) ? -1 : c) * rows + row.codes[i] + 1) * paths + path.codes[i] + 1;
				let id = index.get(number);
				if (id === undefined) {
					id = places.length;
					places.push(placeKey(row.labels[row.codes[i]], c, path.labels[path.codes[i]]));
					index.set(number, id);
				}
				ids[i] = id;
			}
			return { places, ids };
		}));
	return {
		...table,
		columns: [...table.columns, ...named.map(({ name }) => ({ name, kind: /** @type {'text'} */ ('text'), where: 'condition' }))],
		conditions: named.map(({ name }) => name),
		several: conditions.several,
		/** @param {string[]} wanted */
		async read(wanted) {
			const asked = wanted.filter((name) => own.has(name));
			const fromTable = wanted.filter((name) => !own.has(name));
			if (!asked.length) return table.read(fromTable);
			const [data, where] = await Promise.all([fromTable.length ? table.read(fromTable) : {}, placesOfRows()]);
			const out = { ...data };
			for (const name of asked) {
				const builder = new ColumnBuilder('text', table.rows);
				const of = own.get(name);
				const codes = where.places.map((key) => builder.code(conditions.byPlace.get(key)?.[of]));
				for (let i = 0; i < table.rows; i++) builder.codes[i] = codes[where.ids[i]];
				out[name] = builder.done();
			}
			return out;
		}
	};
}
