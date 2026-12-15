import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { valueAt } from './columns.js';
import { IMAGE, openTable } from './index.js';

// The feature table of testdata/anndata-v2 (4 rows), as the table of one image or of
// two.
const source = 'http://data/t';
const folder = new URL('./testdata/anndata-v2/', import.meta.url);
const fetch = async (request) => {
	const url = typeof request === 'string' ? request : request.url;
	try {
		return new Response(await readFile(new URL(url.slice(source.length + 1), folder)));
	} catch {
		return new Response('', { status: 404 });
	}
};
const ref = { path: 'nuclei_features', format: 'AnnData', attributes: { index_key: 'label', index_type: 'int' }, zarrFormat: 2 };
const names = (table) => table.columns.map((column) => column.name);

test('the table of one image in no well: its own columns, no place, and each row carries the path of its image', async () => {
	const alone = await openTable({ source, tables: [ref], fetch });
	const table = await openTable({ source, tables: [{ ...ref, image: 'image.zarr' }], fetch });
	assert.deepEqual(names(table), names(alone));
	assert.deepEqual(names(table), ['label', 'area', 'DAPI_intensity_mean']);
	assert.equal(table.rows, 4);
	assert.equal(table.parts, 1);
	assert.deepEqual(table.carried, [IMAGE]);
	const data = await table.read(['area', IMAGE]);
	assert.deepEqual(Array.from(data.area), Array.from((await alone.read(['area'])).area));
	assert.deepEqual([0, 3].map((row) => valueAt(data[IMAGE], row)), ['image.zarr', 'image.zarr']);
	// Not asked for, not answered.
	assert.deepEqual(Object.keys(await table.read(['area'])), ['area']);
});

test('the tables of two images joined: the place of each as columns, and the path of each in its rows', async () => {
	const table = await openTable({
		source,
		tables: [
			{ ...ref, image: 'plate.zarr/A/01/0', place: { row: 'A', column: '01', path_in_well: '0' } },
			{ ...ref, image: 'other.zarr' }
		],
		fetch
	});
	assert.deepEqual(names(table), ['row', 'column', 'path_in_well', 'label', 'area', 'DAPI_intensity_mean']);
	assert.equal(table.rows, 8);
	const data = await table.read(['row', 'column', IMAGE]);
	assert.deepEqual([3, 4].map((row) => valueAt(data[IMAGE], row)), ['plate.zarr/A/01/0', 'other.zarr']);
	assert.deepEqual([3, 4].map((row) => [valueAt(data.row, row), valueAt(data.column, row)]), [['A', 1], ['', null]]);
});
