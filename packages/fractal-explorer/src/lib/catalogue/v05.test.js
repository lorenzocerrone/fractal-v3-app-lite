import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { openCatalogue, taskOf } from './v05.js';

const source = 'http://127.0.0.1:51234/the-token';
const spike = JSON.parse(readFileSync(new URL('./testdata/spike.json', import.meta.url), 'utf8'));

/** A server of the recorded documents, with a change of some, that counts its reads. */
function server(documents = spike) {
	const asked = [];
	const fetch = async (url) => {
		const path = url.slice(source.length + 1);
		asked.push(path);
		return path in documents && documents[path] !== null
			? new Response(JSON.stringify(documents[path]))
			: new Response('not found', { status: 404 });
	};
	return { fetch, asked };
}

const without = (path, change) => {
	const copy = structuredClone(spike);
	change(copy[path]);
	return copy;
};

test('the dataset of the spike: one plate, two wells, two images, five tables', async () => {
	const { fetch, asked } = server();
	const found = await openCatalogue({ source, fetch });
	assert.deepEqual(found.dataset, { name: 'spike', version: '0.5' });
	assert.deepEqual(found.plates.map((one) => [one.path, one.rows, one.columns, one.wells]), [
		['plate.zarr', ['A'], ['01', '02'], ['plate.zarr/A/01', 'plate.zarr/A/02']]
	]);
	assert.deepEqual(found.wells.map((one) => [one.path, one.row, one.column, one.images]), [
		['plate.zarr/A/01', 'A', '01', ['plate.zarr/A/01/0']],
		['plate.zarr/A/02', 'A', '02', ['plate.zarr/A/02/0']]
	]);
	assert.deepEqual(found.images.map((one) => [one.path, one.labels, one.axes]), [
		['plate.zarr/A/01/0', ['nuclei'], ['y', 'x']],
		['plate.zarr/A/02/0', ['nuclei'], ['y', 'x']]
	]);
	assert.deepEqual(found.tables.map((one) => [one.path, one.level, one.kind, one.format, one.region, one.task.label]), [
		['plate.zarr/A/01/0/tables/nuclei_features', 'image', 'feature', 'AnnData', 'nuclei', 'spike-tasks measure'],
		['plate.zarr/A/01/0/tables/nuclei_ROI_table', 'image', 'masking ROI', 'AnnData', 'nuclei', 'spike-tasks measure'],
		['plate.zarr/A/02/0/tables/nuclei_features', 'image', 'feature', 'AnnData', 'nuclei', 'spike-tasks measure'],
		['plate.zarr/A/02/0/tables/nuclei_ROI_table', 'image', 'masking ROI', 'AnnData', 'nuclei', 'spike-tasks measure'],
		['plate.zarr/tables/big_features', 'plate', 'feature', 'Parquet', null, 'spike-tasks plate_table']
	]);
	// JSON only: no array, no Parquet footer, no label metadata beyond the list.
	assert.ok(asked.every((path) => path.endsWith('zarr.json') || path === 'fractal_dataset.json'), asked.join());
	assert.ok(!asked.some((path) => path.includes('labels/nuclei')));
	assert.equal(found.reads, asked.length);
});

test('a plate opened alone, and an image opened alone', async () => {
	const plate = await openCatalogue({ source, node: 'plate.zarr', fetch: server().fetch });
	assert.equal(plate.dataset, null);
	assert.equal(plate.plates[0].parent, null);
	assert.equal(plate.tables.length, 5);
	const { fetch, asked } = server();
	const image = await openCatalogue({ source, node: '/plate.zarr/A/02/0/', fetch });
	assert.deepEqual(image.images.map((one) => one.path), ['plate.zarr/A/02/0']);
	assert.equal(image.images[0].parent, 'plate.zarr/A/02');
	assert.deepEqual(image.tables.map((one) => one.name), ['nuclei_features', 'nuclei_ROI_table']);
	assert.ok(!asked.includes('fractal_dataset.json'));
});

test('a node with no Fractal block is an error that names it', async () => {
	const documents = without('plate.zarr/A/02/0/zarr.json', (document) => delete document.attributes.fractal);
	await assert.rejects(
		openCatalogue({ source, fetch: server(documents).fetch }),
		/plate.zarr\/A\/02\/0 has no Fractal block .* only data that Fractal v3 wrote/
	);
});

test('a node of another OME-Zarr version, and a dataset of another version, are errors', async () => {
	const old = without('plate.zarr/zarr.json', (document) => (document.attributes.ome.version = '0.4'));
	await assert.rejects(openCatalogue({ source, fetch: server(old).fetch }), /plate.zarr is OME-Zarr 0.4: the explorer reads 0.5 only/);
	const later = without('fractal_dataset.json', (document) => (document.fractal.ome_zarr_version = '1.0'));
	await assert.rejects(openCatalogue({ source, fetch: server(later).fetch }), /The dataset is OME-Zarr 1.0/);
});

test('no fractal_dataset.json says what is missing; a table or a label cannot be opened', async () => {
	await assert.rejects(
		openCatalogue({ source, fetch: server({ ...spike, 'fractal_dataset.json': null }).fetch }),
		/fractal_dataset.json is not in the dataset/
	);
	await assert.rejects(
		openCatalogue({ source, node: 'plate.zarr/tables/big_features', fetch: server().fetch }),
		/is a table, not a plate or well or image/
	);
});

test('a node with no group of tables has no table, and a listed table that is missing is an error', async () => {
	const none = { ...spike, 'plate.zarr/tables/zarr.json': null };
	assert.equal((await openCatalogue({ source, fetch: server(none).fetch })).tables.length, 4);
	const missing = { ...spike, 'plate.zarr/tables/big_features/zarr.json': null };
	await assert.rejects(openCatalogue({ source, fetch: server(missing).fetch }), /big_features\/zarr.json is not in the dataset/);
});

test('the task of a node, from a job and from a probe', () => {
	const table = spike['plate.zarr/tables/big_features/zarr.json'].attributes.fractal;
	assert.deepEqual(taskOf(table), {
		label: 'spike-tasks plate_table',
		package: 'spike-tasks',
		name: 'plate_table',
		version: '0.1.0',
		parameters: { table_name: 'big_features', backend: 'parquet' },
		scan: null
	});
	assert.equal(taskOf(spike['plate.zarr/zarr.json'].attributes.fractal).scan, 'convert_init');
	assert.equal(taskOf(null).label, '');
});
