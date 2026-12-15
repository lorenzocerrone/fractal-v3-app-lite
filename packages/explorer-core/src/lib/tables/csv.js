// A table in CSV (ngio's backend `csv`: `<table>/table.csv`), as ngio and the
// converters write a condition table: a header, then one line for each row, text in
// double quotes. The file is read whole: a condition table is small, and a feature
// table is refused above `CSV_LIMIT`.
import { ColumnBuilder } from './columns.js';

/** The largest file in CSV that the explorer reads, in bytes: it is read whole. */
export const CSV_LIMIT = 50_000_000;

const megabytes = (bytes) => `${bytes < 10e6 ? (bytes / 1e6).toFixed(1) : Math.round(bytes / 1e6)} MB`;

/** What the page says of a file in CSV that is too large to read whole. */
export const tooLarge = (bytes, limit = CSV_LIMIT) =>
	`the table is ${megabytes(bytes)} in CSV, and the explorer reads a table in CSV whole, up to ${megabytes(limit)}. A table in Parquet or in AnnData is read by column, with no such limit.`;

/**
 * The cells of a CSV text (RFC 4180: quotes, a doubled quote in quotes, a line break in
 * quotes, CRLF or LF). Each cell is a string; `quoted` says which cells had quotes.
 *
 * @param {string} text
 * @returns {{ cells: string[][], quoted: boolean[][] }}
 */
export function parseCsv(text) {
	const cells = [];
	const quoted = [];
	let row = [];
	let marks = [];
	let cell = '';
	let inQuotes = false;
	let wasQuoted = false;
	let i = 0;
	const endCell = () => {
		row.push(cell);
		marks.push(wasQuoted);
		cell = '';
		wasQuoted = false;
	};
	const endRow = () => {
		endCell();
		if (!(row.length === 1 && row[0] === '' && !marks[0])) {
			cells.push(row);
			quoted.push(marks);
		}
		row = [];
		marks = [];
	};
	while (i < text.length) {
		const char = text[i];
		if (inQuotes) {
			if (char === '"' && text[i + 1] === '"') {
				cell += '"';
				i += 2;
				continue;
			}
			if (char === '"') inQuotes = false;
			else cell += char;
			i++;
			continue;
		}
		if (char === '"' && cell === '') {
			inQuotes = true;
			wasQuoted = true;
		} else if (char === ',') endCell();
		else if (char === '\n') endRow();
		else if (char === '\r') {
			if (text[i + 1] !== '\n') endRow();
		} else cell += char;
		i++;
	}
	if (cell !== '' || row.length || wasQuoted) endRow();
	return { cells, quoted };
}

/** A number cell: not quoted, and a number. An empty cell is missing. */
const asNumber = (cell, wasQuoted) => (!wasQuoted && cell.trim() !== '' && Number.isFinite(Number(cell)) ? Number(cell) : null);

/**
 * The rows of a CSV text as objects: a number for an unquoted number, null for an
 * empty cell, else the text.
 *
 * @param {string} text
 * @returns {{ names: string[], rows: Record<string, string | number | null>[] }}
 */
export function csvRows(text) {
	const { cells, quoted } = parseCsv(text);
	if (!cells.length) return { names: [], rows: [] };
	const [names, ...lines] = cells;
	const rows = lines.map((line, r) =>
		Object.fromEntries(
			names.map((name, c) => {
				const cell = line[c] ?? '';
				const wasQuoted = quoted[r + 1][c] ?? false;
				if (!wasQuoted && cell === '') return [name, null];
				return [name, asNumber(cell, wasQuoted) ?? cell];
			})
		)
	);
	return { names, rows };
}

/**
 * Read a CSV table.
 *
 * @param {string} url the URL of table.csv
 * @param {{ fetch?: typeof fetch }} [options]
 */
export async function readCsv(url, { fetch = globalThis.fetch } = {}) {
	const answer = await fetch(url);
	if (!answer.ok) throw new Error(`${url}: ${answer.status} ${answer.statusText}`);
	return csvRows(await answer.text());
}

/**
 * A table in CSV with the shape of the readers of Parquet and of AnnData: its count
 * of rows, its columns and `read(names)`, by column. The file is read whole, one
 * time, when the table opens: a file above `limit` is refused, by its size in the
 * answer to a HEAD, or by what was read when the server does not say the size.
 * A column holds numbers when each of its cells is empty or a number with no quotes;
 * an empty cell is a missing value.
 *
 * @param {string} url the URL of table.csv
 * @param {{ fetch?: typeof fetch, limit?: number }} [options]
 */
export async function openCsv(url, { fetch = globalThis.fetch, limit = CSV_LIMIT } = {}) {
	const head = await fetch(url, { method: 'HEAD' }).catch(() => null);
	const said = head?.ok ? head.headers.get('Content-Length') : null;
	if (said !== null && said !== '' && Number(said) > limit) throw new Error(tooLarge(Number(said), limit));
	const answer = await fetch(url);
	if (!answer.ok) throw new Error(`${url}: ${answer.status} ${answer.statusText}`);
	const bytes = await answer.arrayBuffer();
	if (bytes.byteLength > limit) throw new Error(tooLarge(bytes.byteLength, limit));
	const { names, rows } = csvRows(new TextDecoder().decode(bytes));
	const kinds = names.map((name) => (rows.every((row) => row[name] === null || typeof row[name] === 'number') ? 'number' : 'text'));
	/** @type {import('./columns.js').ColumnInfo[]} */
	const columns = names.map((name, at) => ({ name, kind: kinds[at], where: 'csv' }));
	return {
		rows: rows.length,
		columns,
		/** @param {string[]} wanted */
		async read(wanted) {
			return Object.fromEntries(
				wanted.map((name) => {
					const info = columns.find((column) => column.name === name);
					if (!info) throw new Error(`The table has no column ${name}.`);
					const builder = new ColumnBuilder(info.kind, rows.length);
					builder.put(
						0,
						rows.map((row) => row[name])
					);
					return [name, builder.done()];
				})
			);
		}
	};
}
