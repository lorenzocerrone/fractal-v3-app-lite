// A reader of CSV for the first rows of a table (ngio's backend `csv`, the file
// `<table>/table.csv`, which a converter writes for a condition table). A small one,
// of this page: the explorer has its own, in a package that the page does not load.
// The first line holds the names of the columns. A cell in quotes holds commas, line
// breaks and quotes, each written two times. A line ends with LF, CRLF or CR.
// Pure functions, with tests for `node --test`; the reads are in `read.js`.

/** A file up to this size is read whole: the page then knows its count of rows. */
export const WHOLE = 1_000_000;
/** What the page reads of a larger file: its start, by one range of bytes. */
export const START = 64_000;

/**
 * The lines of a text in CSV: each one a list of cells, `{ text, quoted }`. An empty
 * line is no line. `cut`: the text is the start of a longer one, so its last line is
 * dropped when no line break ends it.
 */
export function linesOf(text, cut = false) {
	const lines = [];
	let cells = [];
	let value = '';
	let quoted = false; // the cell began with a quote
	let inside = false; // between the two quotes of a cell
	let at = text.charCodeAt(0) === 0xfeff ? 1 : 0; // a byte order mark is no name
	const endCell = () => {
		cells.push({ text: value, quoted });
		value = '';
		quoted = false;
	};
	const endLine = () => {
		endCell();
		if (cells.length > 1 || cells[0].text || cells[0].quoted) lines.push(cells);
		cells = [];
	};
	for (; at < text.length; at++) {
		const char = text[at];
		if (inside) {
			if (char !== '"') value += char;
			else if (text[at + 1] === '"') {
				value += '"';
				at++;
			} else inside = false;
		} else if (char === '"' && !value && !quoted) {
			quoted = true;
			inside = true;
		} else if (char === ',') endCell();
		else if (char === '\n' || char === '\r') {
			if (char === '\r' && text[at + 1] === '\n') at++;
			endLine();
		} else value += char;
	}
	// What is after the last line break: a last line of a whole file, and of a start
	// of a file the part of a line, which is dropped.
	if (!cut) endLine();
	return lines;
}

/** Whether the text of a cell is a number, as a writer of CSV writes one. */
export const numberText = (text) =>
	/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(text) || /^[+-]?(nan|inf|infinity)$/i.test(text);

/**
 * A table from a text in CSV: `{ columns, rows }`. `columns`: `{ key, name, numeric }`,
 * in the order of the first line. `key` is the place of the column, since two
 * columns can have one name. A column holds numbers, and goes to the right, when the
 * table has a row, none of its cells has quotes and each is a number or empty.
 * `rows`: for each line below the first, the texts of its cells by the place of
 * their column. A line with fewer cells has empty ones, and its cells after the last
 * column are left out.
 */
export function tableOf(text, cut = false) {
	const [head = [], ...lines] = linesOf(text, cut);
	const columns = head.map((one, at) => ({
		key: at,
		name: one.text,
		numeric:
			lines.length > 0 &&
			lines.every((line) => !line[at] || (!line[at].quoted && (!line[at].text || numberText(line[at].text))))
	}));
	const rows = lines.map((line) => head.map((_, at) => line[at]?.text ?? ''));
	return { columns, rows };
}

/** The records of some rows with the columns of the places `keys` only. */
export const pick = (rows, keys) => rows.map((row) => Object.fromEntries(keys.map((key) => [key, row[key]])));
