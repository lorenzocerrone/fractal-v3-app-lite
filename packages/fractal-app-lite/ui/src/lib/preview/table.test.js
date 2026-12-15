// Run with `node --test` (pixi run -e app ui-unit).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
	ROWS,
	COLUMNS,
	formatOf,
	readable,
	formatWords,
	numeric,
	columnsOf,
	cell,
	sizeWords,
	shownColumns,
	toggleColumn
} from './table.js';

test('the format of a table by the attributes of its group', () => {
	assert.equal(formatOf({ backend: 'parquet', type: 'feature_table' }), 'parquet');
	assert.equal(formatOf({ backend: 'anndata_v1' }), 'anndata_v1');
	assert.equal(formatOf({ 'encoding-type': 'anndata' }), 'anndata');
	assert.equal(formatOf({ table: { version: 'example-1' } }), null);
	assert.equal(formatOf(undefined), null);
	assert.equal(readable('parquet'), true);
	assert.equal(readable('csv'), true);
	assert.equal(readable('json'), false);
	assert.equal(readable('anndata_v1'), false);
	assert.equal(readable(null), false);
	assert.equal(formatWords('parquet'), 'Parquet');
	assert.equal(formatWords('anndata_v1'), 'AnnData');
	assert.equal(formatWords('csv'), 'CSV');
	assert.equal(formatWords('zebra'), 'zebra');
	assert.equal(formatWords(null), 'no known format');
});

test('the columns of a flat table, and the ones that hold numbers', () => {
	const schema = [
		{ name: 'root', num_children: 3 },
		{ name: 'label', type: 'INT32' },
		{ name: 'area', type: 'DOUBLE' },
		{ name: 'phase', type: 'BYTE_ARRAY' }
	];
	assert.deepEqual(columnsOf(schema).map((one) => one.name), ['label', 'area', 'phase']);
	assert.deepEqual(columnsOf(schema).map(numeric), [true, true, false]);
	assert.equal(numeric({ type: 'BOOLEAN' }), false);
	assert.deepEqual(columnsOf(undefined), []);
});

test('a value of a cell as text', () => {
	assert.equal(cell(214.5), '214.5');
	assert.equal(cell(1873), '1873');
	assert.equal(cell(0.123456789), '0.123457');
	assert.equal(cell(1204.23456), '1204.23');
	assert.equal(cell(12n), '12');
	assert.equal(cell(NaN), 'NaN');
	assert.equal(cell(Infinity), 'Infinity');
	assert.equal(cell(null), '');
	assert.equal(cell('G1'), 'G1');
	assert.equal(cell(true), 'true');
	assert.equal(cell(new Date('2026-12-13T10:00:00Z')), '2026-12-13T10:00:00.000Z');
	assert.equal(cell({ a: 1n }), '{"a":"1"}');
});

test('a size of a file in a few characters', () => {
	assert.equal(sizeWords(812), '812 B');
	assert.equal(sizeWords(96_000), '96 kB');
	assert.equal(sizeWords(7388), '7.4 kB');
	assert.equal(sizeWords(4_200_000), '4.2 MB');
	assert.equal(sizeWords(-1), '');
	assert.equal(sizeWords(undefined), '');
});

test('the columns in view: the first ones, or the ones chosen, in the order of the table', () => {
	const names = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'];
	assert.equal(ROWS, 6);
	assert.deepEqual(shownColumns(names), names.slice(0, COLUMNS));
	assert.deepEqual(shownColumns(names, ['i', 'a']), ['a', 'i']);
	assert.deepEqual(shownColumns(names, []), names.slice(0, COLUMNS));
	assert.deepEqual(toggleColumn(names, ['a', 'c'], 'b'), ['a', 'b', 'c']);
	assert.deepEqual(toggleColumn(names, ['a', 'c'], 'c'), ['a']);
	// The last column in view stays.
	assert.deepEqual(toggleColumn(names, ['a'], 'a'), ['a']);
});
