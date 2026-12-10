import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { openAnnData } from './anndata.js';
import { readRecords } from './one.js';

// Two tables that ngio 1.1.6 wrote in OME-Zarr 0.4 (Zarr v2): the feature table and the
// condition table of the image A/02 of the plain fixture of ome-zarr-table-explorer.
const BASE = 'http://data/t';
const folder = new URL('./testdata/anndata-v2/', import.meta.url);
const fetch = async (request) => {
	const url = typeof request === 'string' ? request : request.url;
	try {
		return new Response(await readFile(new URL(url.slice(BASE.length + 1), folder)));
	} catch {
		return new Response('', { status: 404 });
	}
};

test('a feature table in AnnData in Zarr v2, as ngio writes it in OME-Zarr 0.4', async () => {
	const attributes = { index_key: 'label', index_type: 'int' };
	const table = await openAnnData(`${BASE}/nuclei_features`, { fetch, attributes, zarrFormat: 2 });
	assert.equal(table.rows, 4);
	assert.deepEqual(
		table.columns.map((column) => [column.name, column.kind, column.where]),
		[
			['label', 'number', 'obs'],
			['area', 'number', 'X'],
			['DAPI_intensity_mean', 'number', 'X']
		]
	);
	const data = await table.read(['label', 'DAPI_intensity_mean']);
	assert.deepEqual(Array.from(data.label), [1, 2, 3, 4]);
	assert.deepEqual(Array.from(data.DAPI_intensity_mean), [3500, 4000, 4500, 5000]);
});

test('Zarr v2 is read only when the catalogue says so: the openers of v3 find nothing', async () => {
	await assert.rejects(openAnnData(`${BASE}/nuclei_features`, { fetch }));
});

test('a condition table in AnnData, with no feature, as records', async () => {
	const found = await readRecords(BASE, { path: 'condition_table', format: 'AnnData', zarrFormat: 2, attributes: {} }, fetch);
	assert.deepEqual(found, {
		names: ['drug', 'dose'],
		rows: [
			{ drug: 'drug A', dose: 10 },
			{ drug: 'drug B', dose: 10 }
		]
	});
});
