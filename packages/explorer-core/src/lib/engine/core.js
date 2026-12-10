// The engine: what the worker computes on the columns it holds. Pure functions on
// typed arrays, so they are tested with node, and the worker (worker.js) only moves
// columns in and results out.
//
// - A filter is a small document, applied in order; the result is a mask
//   (Uint8Array, 1 for a kept row) and the count of rows kept after each filter.
// - A well is a group id for each row, from the columns `row` and `column` of the
//   ngio specification; a statistic by well is one pass over a column.
// - The scatter plot draws points up to LIMIT rows, and a density of the kept rows
//   above (docs/explorer.md, "Plotly in the spike").
import { isText } from '../tables/columns.js';

/** The most points the scatter plot draws as points. */
export const LIMIT = 300_000;

/**
 * @typedef {{ kind: 'range', column: string, min: number | null, max: number | null }} RangeFilter
 * @typedef {{ kind: 'values', column: string, values: (string | number)[], exclude?: boolean }} ValuesFilter
 * @typedef {{ kind: 'polygon', x: string, y: string, points: [number, number][] }} PolygonFilter
 * @typedef {RangeFilter | ValuesFilter | PolygonFilter} Filter
 */

/** The columns that a filter reads. */
export const filterColumns = (filter) => (filter.kind === 'polygon' ? [filter.x, filter.y] : [filter.column]);

/** Whether a point is inside a polygon (even-odd rule). */
export function insidePolygon(px, py, points) {
	let inside = false;
	for (let a = 0, b = points.length - 1; a < points.length; b = a++) {
		const [ax, ay] = points[a];
		const [bx, by] = points[b];
		if (ay > py !== by > py && px < ((bx - ax) * (py - ay)) / (by - ay) + ax) inside = !inside;
	}
	return inside;
}

/**
 * Apply one filter to a mask, in place: a row stays kept only if the filter keeps it.
 * A missing value (NaN, or the text code -1) never passes a range or a polygon.
 *
 * @param {Uint8Array} mask
 * @param {Filter} filter
 * @param {(name: string) => import('../tables/columns.js').ColumnData} column
 */
export function applyFilter(mask, filter, column) {
	const n = mask.length;
	if (filter.kind === 'range') {
		const data = column(filter.column);
		if (isText(data)) throw new Error(`A range needs a number column; ${filter.column} is text.`);
		const min = filter.min ?? -Infinity;
		const max = filter.max ?? Infinity;
		for (let i = 0; i < n; i++) if (mask[i] && !(data[i] >= min && data[i] <= max)) mask[i] = 0;
		return;
	}
	if (filter.kind === 'values') {
		const data = column(filter.column);
		const keep = filter.exclude ? 0 : 1;
		if (isText(data)) {
			const wanted = new Set(filter.values.map(String));
			const hit = new Uint8Array(data.labels.length + 1);
			data.labels.forEach((label, code) => (hit[code + 1] = wanted.has(label) ? 1 : 0));
			// A missing value is the group `(none)` of a condition.
			hit[0] = wanted.has(NONE) ? 1 : 0;
			for (let i = 0; i < n; i++) if (mask[i] && hit[data.codes[i] + 1] !== keep) mask[i] = 0;
		} else {
			const wanted = new Set(filter.values.map(Number));
			for (let i = 0; i < n; i++) if (mask[i] && (wanted.has(data[i]) ? 1 : 0) !== keep) mask[i] = 0;
		}
		return;
	}
	if (filter.kind === 'polygon') {
		const xs = column(filter.x);
		const ys = column(filter.y);
		const points = filter.points;
		if (points.length < 3) return;
		let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
		for (const [x, y] of points) {
			x0 = Math.min(x0, x); x1 = Math.max(x1, x);
			y0 = Math.min(y0, y); y1 = Math.max(y1, y);
		}
		for (let i = 0; i < n; i++) {
			if (!mask[i]) continue;
			const x = xs[i];
			const y = ys[i];
			// Outside the box of the polygon, or missing (NaN fails each comparison).
			if (!(x >= x0 && x <= x1 && y >= y0 && y <= y1) || !insidePolygon(x, y, points)) mask[i] = 0;
		}
		return;
	}
	throw new Error(`Unknown filter ${JSON.stringify(filter)}`);
}

/** The filters in order: the mask after all, and the rows kept after each. */
export function applyFilters(rows, filters, column) {
	const mask = new Uint8Array(rows).fill(1);
	const steps = filters.map((filter) => {
		applyFilter(mask, filter, column);
		let kept = 0;
		for (let i = 0; i < rows; i++) kept += mask[i];
		return kept;
	});
	return { mask, steps, kept: steps.length ? steps[steps.length - 1] : rows };
}

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
/** The standard plates, smallest first: rows × columns. */
const FORMATS = [
	[8, 12],
	[16, 24],
	[32, 48]
];

/** The name of a well: its row and its column on two digits (`A01`). */
export const wellName = (row, column) => `${row}${String(column).padStart(2, '0')}`;

/**
 * The wells of the rows, from the columns `row` (text) and `column` (number): the
 * layout of the plate (the smallest standard plate that holds every well) and a well
 * id for each row (`rowIndex * columns + columnIndex`, -1 with no well).
 *
 * @param {import('../tables/columns.js').TextColumn} rowColumn
 * @param {Float32Array | Float64Array} columnColumn
 */
export function wellsOf(rowColumn, columnColumn) {
	// A to Z, then AA to AF for the 32 rows of a 1536-well plate.
	const rowIndex = rowColumn.labels.map((label) => {
		if (/^[A-Z]$/.test(label)) return LETTERS.indexOf(label);
		if (/^A[A-Z]$/.test(label)) return 26 + LETTERS.indexOf(label[1]);
		return -1;
	});
	let maxRow = 0;
	for (const index of rowIndex) maxRow = Math.max(maxRow, index + 1);
	let maxColumn = 0;
	for (let i = 0; i < columnColumn.length; i++) if (columnColumn[i] > maxColumn) maxColumn = columnColumn[i];
	const [rows, columns] = FORMATS.find(([r, c]) => maxRow <= r && maxColumn <= c) ?? [Math.max(maxRow, 1), Math.max(maxColumn, 1)];
	const n = columnColumn.length;
	const id = new Int32Array(n);
	for (let i = 0; i < n; i++) {
		const code = rowColumn.codes[i];
		const r = code < 0 ? -1 : rowIndex[code];
		const c = columnColumn[i] - 1;
		id[i] = r >= 0 && c >= 0 && c < columns && Number.isInteger(c) ? r * columns + c : -1;
	}
	const rowNames = Array.from({ length: rows }, (_, r) => (r < 26 ? LETTERS[r] : `A${LETTERS[r - 26]}`));
	return { rows: rowNames, columns: Array.from({ length: columns }, (_, c) => c + 1), id };
}

/**
 * A statistic of a column by well, over the kept rows: `mean`, `median` or `count`.
 * A well with no kept value is null (and its count 0).
 *
 * @param {{ rows: string[], columns: number[], id: Int32Array }} wells
 * @param {Float32Array | Float64Array | null} values null for `count`
 * @param {Uint8Array} mask
 * @param {'mean' | 'median' | 'count'} stat
 */
export function byWell(wells, values, mask, stat) {
	const groups = wells.rows.length * wells.columns.length;
	const count = new Float64Array(groups);
	const sum = new Float64Array(groups);
	const n = mask.length;
	for (let i = 0; i < n; i++) {
		const g = wells.id[i];
		if (!mask[i] || g < 0) continue;
		if (values && Number.isNaN(values[i])) continue;
		count[g]++;
		if (values) sum[g] += values[i];
	}
	let result;
	if (stat === 'count' || !values) result = Array.from(count);
	else if (stat === 'mean') result = Array.from(sum, (s, g) => (count[g] ? s / count[g] : null));
	else {
		// The median: the kept values of each well side by side, then each part sorted.
		const start = new Float64Array(groups + 1);
		for (let g = 0; g < groups; g++) start[g + 1] = start[g] + count[g];
		const at = start.slice(0, groups);
		const sorted = new Float64Array(start[groups]);
		for (let i = 0; i < n; i++) {
			const g = wells.id[i];
			if (!mask[i] || g < 0 || Number.isNaN(values[i])) continue;
			sorted[at[g]++] = values[i];
		}
		result = Array.from({ length: groups }, (_, g) => {
			const k = count[g];
			if (!k) return null;
			const part = sorted.subarray(start[g], start[g + 1]).sort();
			return k % 2 ? part[(k - 1) / 2] : (part[k / 2 - 1] + part[k / 2]) / 2;
		});
	}
	const width = wells.columns.length;
	return {
		rows: wells.rows,
		columns: wells.columns,
		values: wells.rows.map((_, r) => result.slice(r * width, (r + 1) * width)),
		counts: wells.rows.map((_, r) => Array.from(count.subarray(r * width, (r + 1) * width)))
	};
}

/** The text of a missing value of a condition, in a group and a legend. */
export const NONE = '(none)';

/**
 * A feature by the values of a text column (a condition): the count of kept rows of
 * each value, and the mean or the median of the feature. Missing values of the text are
 * one group, `(none)`, last. Values of the feature that are missing are not counted in
 * the mean or the median, as for the wells.
 *
 * @param {{ codes: Int32Array, labels: string[] }} groups
 * @param {Float32Array | Float64Array | null} values
 * @param {Uint8Array} mask
 * @param {'mean' | 'median' | 'count'} stat
 * @returns {{ label: string, rows: number, count: number, value: number | null }[]}
 */
export function byCategory(groups, values, mask, stat) {
	const size = groups.labels.length + 1; // the last one: missing
	const at = (code) => (code < 0 ? size - 1 : code);
	const rows = new Float64Array(size);
	const count = new Float64Array(size);
	const sum = new Float64Array(size);
	const n = mask.length;
	for (let i = 0; i < n; i++) {
		if (!mask[i]) continue;
		const g = at(groups.codes[i]);
		rows[g]++;
		if (values && Number.isNaN(values[i])) continue;
		count[g]++;
		if (values) sum[g] += values[i];
	}
	let result;
	if (stat === 'count' || !values) result = Array.from(rows);
	else if (stat === 'mean') result = Array.from(sum, (s, g) => (count[g] ? s / count[g] : null));
	else {
		const parts = Array.from({ length: size }, (_, g) => new Float64Array(count[g]));
		const fill = new Float64Array(size);
		for (let i = 0; i < n; i++) {
			if (!mask[i] || Number.isNaN(values[i])) continue;
			const g = at(groups.codes[i]);
			parts[g][fill[g]++] = values[i];
		}
		result = parts.map((part) => {
			const k = part.length;
			if (!k) return null;
			part.sort();
			return k % 2 ? part[(k - 1) / 2] : (part[k / 2 - 1] + part[k / 2]) / 2;
		});
	}
	const out = groups.labels.map((label, g) => ({ label, rows: rows[g], count: stat === 'count' ? rows[g] : count[g], value: result[g] }));
	out.sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
	if (rows[size - 1]) out.push({ label: NONE, rows: rows[size - 1], count: stat === 'count' ? rows[size - 1] : count[size - 1], value: result[size - 1] });
	return out.filter((group) => group.rows > 0);
}

/**
 * The most values of a condition that a scatter colours: the categorical palette has
 * eight colours, and a ninth is never a made-up one. Above, one colour, and the table
 * by condition.
 */
export const MOST_COLOURS = 8;

/**
 * The kept points of a scatter, one part for each value of a text column: the parts
 * that a colour by condition draws. Null with more values than `MOST_COLOURS`.
 *
 * @returns {{ label: string, x: Float32Array, y: Float32Array }[] | null}
 */
export function splitPoints(xs, ys, mask, groups) {
	const size = groups.labels.length + 1;
	if (size - 1 > MOST_COLOURS) return null;
	const at = (code) => (code < 0 ? size - 1 : code);
	const count = new Int32Array(size);
	const n = mask.length;
	const ok = (i) => mask[i] && !Number.isNaN(xs[i]) && !Number.isNaN(ys[i]);
	for (let i = 0; i < n; i++) if (ok(i)) count[at(groups.codes[i])]++;
	const parts = Array.from({ length: size }, (_, g) => ({
		label: g === size - 1 ? NONE : groups.labels[g],
		x: new Float32Array(count[g]),
		y: new Float32Array(count[g]),
		index: new Uint32Array(count[g])
	}));
	const fill = new Int32Array(size);
	for (let i = 0; i < n; i++) {
		if (!ok(i)) continue;
		const g = at(groups.codes[i]);
		parts[g].x[fill[g]] = xs[i];
		parts[g].index[fill[g]] = i;
		parts[g].y[fill[g]++] = ys[i];
	}
	const named = parts.slice(0, -1).filter((part) => part.x.length);
	named.sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
	return parts[size - 1].x.length ? [...named, parts[size - 1]] : named;
}

/** The least and the most of the finite values of a column. */
export function extent(values) {
	let min = Infinity;
	let max = -Infinity;
	for (let i = 0; i < values.length; i++) {
		const v = values[i];
		if (v < min) min = v;
		if (v > max) max = v;
	}
	return min <= max ? [min, max] : [0, 1];
}

/**
 * A histogram of a column: the bins over all its values, the counts of all rows and
 * of the kept rows.
 */
export function histogram(values, mask, bins = 60) {
	const [min, max] = extent(values);
	const width = max > min ? (max - min) / bins : 1;
	const all = new Float64Array(bins);
	const kept = new Float64Array(bins);
	for (let i = 0; i < values.length; i++) {
		const v = values[i];
		if (Number.isNaN(v)) continue;
		const b = Math.min(bins - 1, Math.floor((v - min) / width));
		all[b]++;
		if (mask[i]) kept[b]++;
	}
	const edges = Array.from({ length: bins + 1 }, (_, b) => min + b * width);
	return { edges, all: Array.from(all), kept: Array.from(kept) };
}

/**
 * What the scatter plot draws. Up to `limit` points as points: the kept ones, the
 * filtered-out ones when all fit, and the kept ones of the selected well. Above, a
 * density of the kept rows on a grid of `bins` × `bins`.
 */
export function scatter(xs, ys, mask, { limit = LIMIT, bins = 200, wellId = null, well = -1 } = {}) {
	const n = mask.length;
	let kept = 0;
	let all = 0;
	for (let i = 0; i < n; i++) {
		if (Number.isNaN(xs[i]) || Number.isNaN(ys[i])) continue;
		all++;
		kept += mask[i];
	}
	const range = { x: extent(xs), y: extent(ys) };
	const inWell = (i) => well >= 0 && wellId !== null && wellId[i] === well;
	const take = (want) => {
		let count = 0;
		for (let i = 0; i < n; i++) if (want(i) && !Number.isNaN(xs[i]) && !Number.isNaN(ys[i])) count++;
		const x = new Float32Array(count);
		const y = new Float32Array(count);
		// The row of each point: a click on a point names its row.
		const index = new Uint32Array(count);
		for (let i = 0, j = 0; i < n; i++) {
			if (want(i) && !Number.isNaN(xs[i]) && !Number.isNaN(ys[i])) {
				x[j] = xs[i];
				index[j] = i;
				y[j++] = ys[i];
			}
		}
		return { x, y, index };
	};
	const selected = well >= 0 ? take((i) => mask[i] && inWell(i)) : null;
	if (kept <= limit) {
		return {
			mode: 'points',
			total: all,
			kept: take((i) => mask[i]),
			out: all <= limit ? take((i) => !mask[i]) : null,
			selected,
			range
		};
	}
	const [x0, x1] = range.x;
	const [y0, y1] = range.y;
	const wx = (x1 - x0) / bins || 1;
	const wy = (y1 - y0) / bins || 1;
	const z = new Float32Array(bins * bins);
	for (let i = 0; i < n; i++) {
		if (!mask[i]) continue;
		const x = xs[i];
		const y = ys[i];
		if (Number.isNaN(x) || Number.isNaN(y)) continue;
		const bx = Math.min(bins - 1, Math.floor((x - x0) / wx));
		const by = Math.min(bins - 1, Math.floor((y - y0) / wy));
		z[by * bins + bx]++;
	}
	return {
		mode: 'density',
		total: all,
		kept,
		density: { z, bins, x0, y0, wx, wy },
		selected: selected && selected.x.length <= limit ? selected : null,
		range
	};
}

/** A text cell of CSV: quoted when it holds a comma, a quote or a line break. */
const csvCell = (value) => {
	if (value === null || value === undefined) return '';
	const text = String(value);
	return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};

/** The kept rows of some columns, as CSV with a header line. */
export function toCsv(names, columns, mask) {
	const lines = [names.map(csvCell).join(',')];
	const data = names.map((name) => columns[name]);
	for (let i = 0; i < mask.length; i++) {
		if (!mask[i]) continue;
		lines.push(
			data
				.map((column) => {
					if (isText(column)) return csvCell(column.codes[i] < 0 ? null : column.labels[column.codes[i]]);
					return Number.isNaN(column[i]) ? '' : String(column[i]);
				})
				.join(',')
		);
	}
	return `${lines.join('\n')}\n`;
}
