// A table in CSV (ngio's backend `csv`: `<table>/table.csv`), as ngio and the
// converters write a condition table: a header, then one line for each row, text in
// double quotes. Small tables only: the file is read whole.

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
