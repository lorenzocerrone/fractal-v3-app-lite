// The table reader: one interface, "these columns of this table", whatever the file.
//
//   const table = await openTable(spec)       // the rows and the list of columns
//   const data = await table.read(['row', 'area'])
//
// A spec names either one table (a plate table, or the table of one image), or the
// tables of one name in many images, read one by one and joined. A joined table gets
// the plate-location columns of the ngio specification (`row`, `column`,
// `path_in_well`) from the place of each image, so the rest of the explorer sees the
// same columns as in a plate table.
import { fileUrl } from '../catalogue/http.js';
import { limit } from '../catalogue/limit.js';
import { openAnnData } from './anndata.js';
import { ColumnBuilder, concatColumns } from './columns.js';
import { readConditions, withConditions } from './conditions.js';
import { openParquet } from './parquet.js';

/** The plate-location columns of the ngio specification. */
export const KEYS = ['row', 'column', 'path_in_well'];

/**
 * @typedef {{ path: string, format: string, attributes?: Record<string, any> }} TableRef
 * @typedef {{ row: string, column: string, path_in_well: string }} Place
 * @typedef {{ source: string, tables: (TableRef & { place?: Place })[], fetch?: typeof fetch,
 *   conditions?: { path: string, place: Place }[],
 *   concurrency?: number, onProgress?: (done: number, total: number) => void }} TableSpec
 */

/** Open one table file by its format. */
export async function openOne(source, table, fetch) {
	if (table.format === 'Parquet') return openParquet(fileUrl(source, `${table.path}/table.parquet`), { fetch });
	if (table.format === 'AnnData') return openAnnData(fileUrl(source, table.path), { fetch, attributes: table.attributes });
	throw new Error(`${table.path}: the explorer reads tables in Parquet or AnnData, not ${table.format}.`);
}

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
	if (parts.length === 1 && !parts[0].table.place) return parts[0].reader;

	// The columns that every part has, in the order of the first; then the keys.
	const names = parts[0].reader.columns.filter((column) =>
		parts.every(({ reader }) => reader.columns.some((other) => other.name === column.name))
	);
	const own = new Set(names.map((column) => column.name));
	/** @type {import('./columns.js').ColumnInfo[]} */
	const keys = [
		{ name: 'row', kind: 'text', where: 'place' },
		{ name: 'column', kind: 'number', where: 'place' },
		{ name: 'path_in_well', kind: 'text', where: 'place' }
	].filter((key) => !own.has(key.name));
	const columns = [...keys, ...names];
	const rows = parts.reduce((sum, { reader }) => sum + reader.rows, 0);

	return {
		rows,
		columns,
		parts: parts.length,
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
			return out;
		}
	};
}
