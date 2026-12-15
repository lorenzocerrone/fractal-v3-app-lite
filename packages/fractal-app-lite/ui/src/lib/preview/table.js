// The first rows of a table: what the page reads of a table node, and how it writes
// it. A table in Parquet (ngio's backend `parquet`, the file `<table>/table.parquet`)
// is read in the page with hyparquet, by ranges of bytes: the footer, then the first
// rows of the columns in view, and nothing else. A table in CSV (the backend `csv`,
// the file `<table>/table.csv`) is read whole when it is small, and else its start:
// `csv.js`. A table in AnnData (the backend `anndata`, ngio's default: the group of the
// table holds `X`, `obs` and `var`) is read with zarrita, the first rows of each array:
// `anndata.js`. A table in JSON has no preview.
// Pure functions, with tests for `node --test`; the reads are in `read.js`.
import { PREVIEW } from '../words.js';

/** The rows and the columns that the preview shows at first. */
export const ROWS = 6;
export const COLUMNS = 7;

/** The format of a table by the attributes of its group, as ngio writes them. */
export function formatOf(attrs) {
	const backend = attrs?.backend ?? (attrs?.['encoding-type'] === 'anndata' ? 'anndata' : null);
	return typeof backend === 'string' ? backend : null;
}

/** Whether the page reads a table of this format. */
export const readable = (format) => format === 'parquet' || format === 'csv' || anndata(format);

/** Whether a format is AnnData: `anndata`, and `anndata_v1`, the name ngio writes. */
export const anndata = (format) => format === 'anndata' || format === 'anndata_v1';

/** The words of a format: `Parquet`, `AnnData`. */
export function formatWords(format) {
	return PREVIEW.formats[format] ?? format ?? PREVIEW.noFormat;
}

/** Whether a column of the Parquet schema holds numbers: they go to the right. */
export const numeric = (element) => !['BYTE_ARRAY', 'FIXED_LEN_BYTE_ARRAY', 'BOOLEAN'].includes(element?.type);

/** The leaves of a Parquet schema below its root: the columns of a flat table. */
export const columnsOf = (schema) => (schema ?? []).slice(1).filter((one) => !one.num_children);

/** A value of a cell as text. A number keeps six significant digits at most. */
export function cell(value) {
	if (value === null || value === undefined) return '';
	if (typeof value === 'bigint') return String(value);
	if (typeof value === 'number') {
		if (Number.isNaN(value)) return 'NaN';
		if (Number.isInteger(value) || !Number.isFinite(value)) return String(value);
		return String(Number(value.toPrecision(6)));
	}
	if (value instanceof Date) return value.toISOString();
	if (typeof value === 'object') return JSON.stringify(value, (_, one) => (typeof one === 'bigint' ? String(one) : one));
	return String(value);
}

/** A size of a file in a few characters: `812 B`, `96 kB`, `4.2 MB`. */
export function sizeWords(bytes) {
	if (!Number.isFinite(bytes) || bytes < 0) return '';
	if (bytes < 1000) return `${bytes} B`;
	const units = ['kB', 'MB', 'GB', 'TB'];
	let value = bytes;
	let unit = -1;
	while (value >= 1000 && unit < units.length - 1) {
		value /= 1000;
		unit++;
	}
	return `${value < 10 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`;
}

/**
 * The columns in view: the ones the person chose, in the order of the table, or the
 * first `COLUMNS`. `names`: all the names of the table.
 */
export function shownColumns(names, chosen = null) {
	if (chosen?.length) return names.filter((one) => chosen.includes(one));
	return names.slice(0, COLUMNS);
}

/** The columns in view after a click on `name` in the menu: in or out, never none. */
export function toggleColumn(names, shown, name) {
	const next = shown.includes(name) ? shown.filter((one) => one !== name) : [...shown, name];
	return next.length ? names.filter((one) => next.includes(one)) : shown;
}
