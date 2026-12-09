import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ColumnBuilder } from '../tables/columns.js';
import { applyFilters, byWell, histogram, insidePolygon, scatter, toCsv, wellName, wellsOf } from './core.js';

const text = (values) => {
	const builder = new ColumnBuilder('text', values.length);
	builder.put(0, values);
	return builder.done();
};
const numbers = (values) => Float64Array.from(values, (v) => (v === null ? NaN : v));

// Six cells in three wells: A01 (two), A02 (two), B12 (one), and one with no row.
const columns = {
	row: text(['A', 'A', 'A', 'A', 'B', null]),
	column: numbers([1, 1, 2, 2, 12, 3]),
	area: numbers([10, 20, 30, null, 50, 60]),
	kind: text(['big', 'small', 'big', 'big', 'small', 'big'])
};
const column = (name) => columns[name];

test('filters apply in order, with the count after each; a missing value never passes a range', () => {
	const { mask, steps, kept } = applyFilters(
		6,
		[
			{ kind: 'range', column: 'area', min: 15, max: null },
			{ kind: 'values', column: 'kind', values: ['big'] }
		],
		column
	);
	assert.deepEqual(steps, [4, 2]);
	assert.equal(kept, 2);
	assert.deepEqual([...mask], [0, 0, 1, 0, 0, 1]);
});

test('a set of values keeps or excludes, on text and on numbers', () => {
	const exclude = applyFilters(6, [{ kind: 'values', column: 'row', values: ['A'], exclude: true }], column);
	assert.deepEqual([...exclude.mask], [0, 0, 0, 0, 1, 1]);
	const columnsOne = applyFilters(6, [{ kind: 'values', column: 'column', values: [2, 12] }], column);
	assert.deepEqual([...columnsOne.mask], [0, 0, 1, 1, 1, 0]);
});

test('a polygon keeps the points inside it', () => {
	const square = [
		[0, 0],
		[2, 0],
		[2, 2],
		[0, 2]
	];
	assert.equal(insidePolygon(1, 1, square), true);
	assert.equal(insidePolygon(3, 1, square), false);
	const xy = { x: numbers([1, 3, 1, NaN]), y: numbers([1, 1, 1.5, 1]) };
	const { mask } = applyFilters(4, [{ kind: 'polygon', x: 'x', y: 'y', points: square }], (name) => xy[name]);
	assert.deepEqual([...mask], [1, 0, 1, 0]);
});

test('the wells of the rows, on the smallest standard plate', () => {
	const wells = wellsOf(columns.row, columns.column);
	assert.equal(wells.rows.length, 8);
	assert.deepEqual(wells.columns, Array.from({ length: 12 }, (_, c) => c + 1));
	assert.deepEqual([...wells.id], [0, 0, 1, 1, 12 + 11, -1]);
	assert.equal(wellName('B', 12), 'B12');
	const big = wellsOf(text(['P']), numbers([24]));
	assert.deepEqual([big.rows.length, big.columns.length, big.id[0]], [16, 24, 383]);
});

test('mean, median and count by well, over the kept rows only', () => {
	const wells = wellsOf(columns.row, columns.column);
	const all = new Uint8Array(6).fill(1);
	const mean = byWell(wells, columns.area, all, 'mean');
	assert.deepEqual([mean.values[0][0], mean.values[0][1], mean.values[1][11], mean.values[0][5]], [15, 30, 50, null]);
	assert.deepEqual([mean.counts[0][0], mean.counts[0][1]], [2, 1]);
	const median = byWell(wells, numbers([5, 1, 3, 9, 4, 0]), all, 'median');
	assert.deepEqual([median.values[0][0], median.values[0][1]], [3, 6]);
	const some = Uint8Array.from([1, 0, 1, 1, 0, 1]);
	const count = byWell(wells, null, some, 'count');
	assert.deepEqual([count.values[0][0], count.values[0][1], count.values[1][11]], [1, 2, 0]);
});

test('a histogram counts all rows and the kept rows in the same bins', () => {
	const values = numbers([0, 1, 2, 3, NaN]);
	const { edges, all, kept } = histogram(values, Uint8Array.from([1, 0, 1, 1, 1]), 3);
	assert.deepEqual(edges, [0, 1, 2, 3]);
	assert.deepEqual(all, [1, 1, 2]);
	assert.deepEqual(kept, [1, 0, 2]);
});

test('the scatter is points up to the limit, then a density of the kept rows', () => {
	const xs = numbers([0, 1, 2, 3]);
	const ys = numbers([0, 1, 2, NaN]);
	const mask = Uint8Array.from([1, 0, 1, 1]);
	const points = scatter(xs, ys, mask, { limit: 10 });
	assert.equal(points.mode, 'points');
	assert.deepEqual([...points.kept.x], [0, 2]);
	assert.deepEqual([...points.out.x], [1]);
	const dense = scatter(xs, ys, mask, { limit: 1, bins: 2 });
	assert.equal(dense.mode, 'density');
	assert.equal(dense.kept, 2);
	assert.deepEqual([...dense.density.z], [1, 0, 0, 1]);
	// The kept points of the selected well, in both modes.
	const wellId = Int32Array.from([5, 5, 7, 5]);
	assert.deepEqual([...scatter(xs, ys, mask, { limit: 10, wellId, well: 5 }).selected.x], [0]);
});

test('the kept rows as CSV, with quotes where needed and empty cells for missing values', () => {
	const csv = toCsv(['row', 'area'], { row: text(['A', 'B,C', null]), area: numbers([1.5, NaN, 3]) }, Uint8Array.from([1, 1, 1]));
	assert.equal(csv, 'row,area\nA,1.5\n"B,C",\n,3\n');
});

test('a feature by condition: count, mean, median; missing values last as (none)', async () => {
	const { byCategory, NONE } = await import('./core.js');
	const groups = { labels: ['b', 'a'], codes: Int32Array.from([0, 0, 1, -1, 1, 0]) };
	const values = Float64Array.from([1, 3, 10, 7, NaN, 8]);
	const mask = Uint8Array.from([1, 1, 1, 1, 1, 0]);
	assert.deepEqual(byCategory(groups, values, mask, 'mean'), [
		{ label: 'a', rows: 2, count: 1, value: 10 },
		{ label: 'b', rows: 2, count: 2, value: 2 },
		{ label: NONE, rows: 1, count: 1, value: 7 }
	]);
	assert.deepEqual(
		byCategory(groups, values, Uint8Array.from([1, 1, 1, 0, 1, 1]), 'median').map((g) => [g.label, g.value]),
		[['a', 10], ['b', 3]]
	);
	assert.deepEqual(
		byCategory(groups, null, mask, 'count').map((g) => [g.label, g.value]),
		[['a', 2], ['b', 2], [NONE, 1]]
	);
});

test('the kept points by condition, and (none) as a value of a set filter', async () => {
	const { splitPoints, applyFilters, NONE } = await import('./core.js');
	const groups = { labels: ['b', 'a'], codes: Int32Array.from([0, 1, -1, 0]) };
	const xs = Float64Array.from([1, 2, 3, NaN]);
	const parts = splitPoints(xs, xs, Uint8Array.from([1, 1, 1, 1]), groups);
	assert.deepEqual(parts.map((part) => [part.label, Array.from(part.x)]), [['a', [2]], ['b', [1]], [NONE, [3]]]);
	const many = { labels: Array.from({ length: 9 }, (_, k) => `c${k}`), codes: Int32Array.from([0]) };
	assert.equal(splitPoints(xs.subarray(0, 1), xs.subarray(0, 1), Uint8Array.from([1]), many), null);
	const { kept } = applyFilters(4, [{ kind: 'values', column: 'drug', values: [NONE, 'a'] }], () => groups);
	assert.equal(kept, 2);
});
