import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { openCatalogue, splitAddress } from './plain.js';

// The metadata documents of the plain fixture (tests/fixtures/make_plain_fixture.py),
// in OME-Zarr 0.4 and 0.5: no Fractal block, no fractal_dataset.json.
const dump = (version) => JSON.parse(readFileSync(new URL(`./testdata/plain-${version}.json`, import.meta.url), 'utf8'));
const source = 'http://data/plain';
const serve = (documents) => {
	const seen = [];
	const fetch = async (url) => {
		const path = url.slice(source.length + 1);
		seen.push(path);
		return path in documents ? new Response(JSON.stringify(documents[path])) : new Response('', { status: 404 });
	};
	return { fetch, seen };
};

for (const version of ['0.4', '0.5']) {
	test(`a plate of OME-Zarr ${version}: wells, images, labels and tables, with no Fractal block`, async () => {
		const { fetch } = serve(dump(version));
		const found = await openCatalogue({ source, node: 'plate.zarr', fetch });
		assert.equal(found.version, version);
		assert.equal(found.zarrFormat, version === '0.4' ? 2 : 3);
		assert.deepEqual(found.capabilities, { provenance: false, freshness: false });
		assert.equal(found.dataset, null);
		assert.deepEqual(found.plates.map((one) => [one.path, one.plate, one.rows, one.columns, one.wells]), [
			['plate.zarr', 'plain', ['A'], ['01', '02'], ['plate.zarr/A/01', 'plate.zarr/A/02']]
		]);
		assert.deepEqual(found.wells.map((one) => [one.path, one.row, one.column, one.images]), [
			['plate.zarr/A/01', 'A', '01', ['plate.zarr/A/01/0']],
			['plate.zarr/A/02', 'A', '02', ['plate.zarr/A/02/0']]
		]);
		assert.deepEqual(found.images.map((one) => [one.path, one.labels, one.axes]), [
			['plate.zarr/A/01/0', ['nuclei'], ['y', 'x']],
			['plate.zarr/A/02/0', ['nuclei'], ['y', 'x']]
		]);
		const conditions = version === '0.4' ? 'AnnData' : 'Parquet';
		assert.deepEqual(
			found.tables.filter((one) => one.parent !== 'plate.zarr/A/02/0').map((one) => [one.path, one.level, one.kind, one.format, one.region, one.explorable]),
			[
				['plate.zarr/A/01/0/tables/condition_table', 'image', 'condition', conditions, null, false],
				['plate.zarr/A/01/0/tables/nuclei_features', 'image', 'feature', 'AnnData', 'nuclei', true],
				['plate.zarr/A/01/0/tables/nuclei_ROI_table', 'image', 'masking ROI', 'AnnData', 'nuclei', false],
				['plate.zarr/tables/big_features', 'plate', 'feature', 'Parquet', null, true]
			]
		);
		for (const table of found.tables) {
			assert.equal(table.fractal, null);
			assert.equal(table.task.label, '');
			assert.equal(table.zarrFormat, found.zarrFormat);
		}
	});
}

test('the root says the Zarr format: one zarr.json asked for in 0.4, then only .zattrs', async () => {
	const { fetch, seen } = serve(dump('0.4'));
	await openCatalogue({ source, node: 'plate.zarr', fetch });
	assert.deepEqual(seen.filter((path) => path.endsWith('zarr.json')), ['plate.zarr/zarr.json']);
	const { fetch: fetch5, seen: seen5 } = serve(dump('0.5'));
	await openCatalogue({ source, node: 'plate.zarr', fetch: fetch5 });
	assert.deepEqual(seen5.filter((path) => path.endsWith('.zattrs')), []);
});

test('a well or an image opened alone', async () => {
	const { fetch } = serve(dump('0.4'));
	const well = await openCatalogue({ source, node: 'plate.zarr/A/02', fetch });
	assert.deepEqual([well.plates.length, well.wells.map((one) => one.path), well.images.length], [0, ['plate.zarr/A/02'], 1]);
	const image = await openCatalogue({ source, node: 'plate.zarr/A/02/0', fetch });
	assert.deepEqual([image.wells.length, image.images.map((one) => [one.path, one.parent])], [0, [['plate.zarr/A/02/0', 'plate.zarr/A/02']]]);
	assert.equal(image.tables.length, 3);
});

test('what is not a plate, a well or an image is an error with a text', async () => {
	const { fetch } = serve(dump('0.4'));
	await assert.rejects(openCatalogue({ source, node: 'nothing.zarr', fetch }), /no zarr.json and no .zattrs/);
	await assert.rejects(openCatalogue({ source, node: 'plate.zarr/A/01/0/labels', fetch }), /not an OME-Zarr plate, well or image/);
	await assert.rejects(openCatalogue({ source, node: '', fetch }), /not of the folder that holds it/);
});

test('the address of a URL: the folder that holds the OME-Zarr, and its name', () => {
	assert.deepEqual(splitAddress('http://host/data/plate.zarr/'), { source: 'http://host/data', node: 'plate.zarr' });
	assert.deepEqual(splitAddress(' https://host/a/b/plate.zarr/B/03/0 '), { source: 'https://host/a/b/plate.zarr/B/03', node: '0' });
	assert.deepEqual(splitAddress('http://host'), { source: 'http://host', node: '' });
});
