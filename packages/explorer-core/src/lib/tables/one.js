// One table file, opened by its format: Parquet (`<table>/table.parquet`), AnnData
// (the group of the table, in Zarr v2 or v3) or CSV (`<table>/table.csv`, read whole,
// up to a limit: `csv.js`).
import { fileUrl } from '../catalogue/http.js';
import { openAnnData } from './anndata.js';
import { openCsv, readCsv } from './csv.js';
import { openParquet } from './parquet.js';

/**
 * @typedef {{ path: string, format: string, attributes?: Record<string, any>, zarrFormat?: 2 | 3 }} TableRef
 */

/**
 * Open one table file by its format.
 *
 * @param {string} source
 * @param {TableRef} table
 * @param {typeof fetch} [fetch]
 */
export async function openOne(source, table, fetch) {
	if (table.format === 'Parquet') return openParquet(fileUrl(source, `${table.path}/table.parquet`), { fetch });
	if (table.format === 'AnnData') return openAnnData(fileUrl(source, table.path), { fetch, attributes: table.attributes, zarrFormat: table.zarrFormat });
	if (table.format === 'CSV') {
		return openCsv(fileUrl(source, `${table.path}/table.csv`), { fetch }).catch((error) => {
			throw new Error(`${table.path}: ${error.message}`);
		});
	}
	throw new Error(`${table.path}: the explorer reads tables in AnnData, in Parquet and in CSV, not in ${table.format}.`);
}

/**
 * The rows of a small table as records, `{ names, rows: [{name: value}] }`, whatever
 * its format: a value is a number, a text, or null when missing. The index of the table
 * is not one of its names.
 *
 * @param {string} source
 * @param {TableRef} table
 * @param {typeof fetch} [fetch]
 * @returns {Promise<{ names: string[], rows: Record<string, string | number | null>[] }>}
 */
export async function readRecords(source, table, fetch) {
	if (table.format === 'CSV') return readCsv(fileUrl(source, `${table.path}/table.csv`), { fetch });
	const reader = await openOne(source, table, fetch);
	const indexKey = table.attributes?.index_key;
	const names = reader.columns.filter((column) => !column.index && column.name !== indexKey).map((column) => column.name);
	const data = await reader.read(names);
	const rows = Array.from({ length: reader.rows }, (_, i) => {
		const row = {};
		for (const name of names) {
			const column = data[name];
			if (ArrayBuffer.isView(column)) row[name] = Number.isNaN(column[i]) ? null : column[i];
			else row[name] = column.codes[i] < 0 ? null : column.labels[column.codes[i]];
		}
		return row;
	});
	return { names, rows };
}
