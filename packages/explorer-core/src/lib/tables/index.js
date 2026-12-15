// The table reader: one interface, "these columns of this table", whatever the file.
//
//   const table = await openTable(spec)       // the rows and the list of columns
//   const data = await table.read(['row', 'area'])
//
// A spec names either one table (a plate table, or the table of one image), or the
// tables of one name in many images, read one by one and joined. A joined table gets
// the plate-location columns of the ngio specification (`row`, `column`,
// `path_in_well`) from the place of each image, so the rest of the explorer sees the
// same columns as in a plate table. Each of its rows also carries the path of its image
// (`IMAGE`), which `read` answers and the list of columns does not hold: it finds the
// object of a row (lib/locate.js) also for an image that is in no well, and it is no
// column of the table for a person.
import { limit } from '../catalogue/limit.js';
import { ColumnBuilder, concatColumns } from './columns.js';
import { readConditions, withConditions } from './conditions.js';
import { openOne } from './one.js';

export { openOne };

/** The plate-location columns of the ngio specification. */
export const KEYS = ['row', 'column', 'path_in_well'];

/** What a row of the image tables carries beside its place: the path of its image. */
export const IMAGE = 'image_path';

/**
 * @typedef {import('./one.js').TableRef} TableRef
 * @typedef {{ row: string, column: string, path_in_well: string }} Place
 * @typedef {{ source: string, tables: (TableRef & { place?: Place, image?: string })[], fetch?: typeof fetch,
 *   conditions?: (TableRef & { place: Place })[],
 *   concurrency?: number, onProgress?: (done: number, total: number) => void }} TableSpec
 */

/** The number of a column name of a plate (`"01"` → 1), as a plate table stores it. */
export const columnNumber = (name) => (/^\d+$/.test(String(name)) ? Number(name) : NaN);

/**
 * A table to read: one file, or many joined; with the conditions of its images, when
 * the spec names condition tables and the table has the plate-location columns.
 *
 * @param {TableSpec} spec
 */
export async function openTable(spec) {
	const [table, conditions] = await Promise.all([
		openFeatures(spec),
		spec.conditions?.length ? readConditions(spec.source, spec.conditions, spec) : null
	]);
	const placed = KEYS.every((key) => table.columns.some((column) => column.name === key));
	return conditions && placed ? withConditions(table, conditions) : table;
}

/** @param {TableSpec} spec */
async function openFeatures({ source, tables, fetch, concurrency = 8, onProgress }) {
	if (tables.length === 0) throw new Error('No table to open.');
	const run = limit(concurrency);
	let opened = 0;
	const parts = await Promise.all(
		tables.map((table) =>
			run(async () => {
				const reader = await openOne(source, table, fetch);
				onProgress?.(++opened, tables.length);
				return { table, reader };
			})
		)
	);
	const [first] = parts;
	if (parts.length === 1 && !first.table.place && !first.table.image) return first.reader;

	// The columns that every part has, in the order of the first; then the keys.
	const names = first.reader.columns.filter((column) =>
		parts.every(({ reader }) => reader.columns.some((other) => other.name === column.name))
	);
	const own = new Set(names.map((column) => column.name));
	/** @type {import('./columns.js').ColumnInfo[]} */
	// The table of one image that is in no well has no place: it gets no key.
	const placed = parts.length > 1 || Boolean(first.table.place);
	const keys = [
		{ name: 'row', kind: 'text', where: 'place' },
		{ name: 'column', kind: 'number', where: 'place' },
		{ name: 'path_in_well', kind: 'text', where: 'place' }
	].filter((key) => placed && !own.has(key.name));
	const columns = [...keys, ...names];
	const rows = parts.reduce((sum, { reader }) => sum + reader.rows, 0);
	// The path of the image of each row, unless the files have a column of that name.
	const carried = !own.has(IMAGE) && parts.some(({ table }) => table.image) ? [IMAGE] : [];

	return {
		rows,
		columns,
		parts: parts.length,
		/** The names that `read` answers and `columns` does not list. */
		carried,
		/** @param {string[]} wanted */
		async read(wanted) {
			const fromFiles = wanted.filter((name) => own.has(name));
			let done = 0;
			const read = await Promise.all(
				parts.map(({ reader }) =>
					run(async () => {
						const data = fromFiles.length ? await reader.read(fromFiles) : {};
						onProgress?.(++done, parts.length);
						return data;
					})
				)
			);
			const out = {};
			for (const name of fromFiles) out[name] = concatColumns(read.map((data) => data[name]));
			for (const key of keys) {
				if (!wanted.includes(key.name)) continue;
				const builder = new ColumnBuilder(key.kind, rows);
				let at = 0;
				for (const { table, reader } of parts) {
					const place = table.place ?? { row: '', column: '', path_in_well: '' };
					const value = key.name === 'column' ? columnNumber(place.column) : place[key.name];
					builder.put(at, new Array(reader.rows).fill(value));
					at += reader.rows;
				}
				out[key.name] = builder.done();
			}
			if (carried.length && wanted.includes(IMAGE)) {
				const builder = new ColumnBuilder('text', rows);
				let at = 0;
				for (const { table, reader } of parts) {
					builder.codes.fill(builder.code(table.image), at, at + reader.rows);
					at += reader.rows;
				}
				out[IMAGE] = builder.done();
			}
			return out;
		}
	};
}
