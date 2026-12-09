import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { freshness, freshnessText, tableInputs } from './fresh.js';
import { openCatalogue } from './v05.js';

const source = 'http://127.0.0.1:51234/the-token';
const spike = JSON.parse(readFileSync(new URL('./testdata/spike.json', import.meta.url), 'utf8'));
const PLATE = 'plate.zarr/tables/big_features';
const FIRST = 'plate.zarr/A/01/0/tables/nuclei_features';
const SECOND = 'plate.zarr/A/02/0/tables/nuclei_features';

/** The catalogue of the recorded spike, after a change of its documents. */
async function open(change = () => {}) {
	const documents = structuredClone(spike);
	change(documents);
	const fetch = async (url) => {
		const path = url.slice(source.length + 1);
		return path in documents ? new Response(JSON.stringify(documents[path])) : new Response('', { status: 404 });
	};
	const catalogue = await openCatalogue({ source, fetch });
	return { catalogue, plate: catalogue.tables.find((table) => table.path === PLATE) };
}

const block = (documents, path) => documents[`${path}/zarr.json`].attributes.fractal;

test('the tables in a provenance: the secondary tables, not the plate', () => {
	const inputs = tableInputs(block(spike, PLATE));
	assert.deepEqual(
		inputs.map((input) => input.path),
		[FIRST, SECOND]
	);
	assert.match(inputs[0].hash, /^[0-9a-f]{64}$/);
	assert.deepEqual(tableInputs(null), []);
	assert.deepEqual(tableInputs({ provenance: { primary: { path: 'plate.zarr', node: 'x' } } }), []);
});

test('the plate table of the spike is the join of the image tables there', async () => {
	const { catalogue, plate } = await open();
	assert.deepEqual(plate.fresh, { current: true, read: 2, changed: [], gone: [], added: [], names: ['nuclei_features'] });
	assert.equal(freshnessText(plate.fresh), '');
	// A table made from no table has no answer.
	assert.equal(catalogue.tables.find((table) => table.path === FIRST).fresh, null);
});

test('an image table written again since: changed', async () => {
	const { plate } = await open((documents) => {
		block(documents, SECOND).hash = 'f'.repeat(64);
	});
	assert.equal(plate.fresh.current, false);
	assert.deepEqual(plate.fresh.changed, [SECOND]);
	assert.equal(freshnessText(plate.fresh), 'Out of date: of the nuclei_features tables, 1 table written again since.');
});

test('an image table that the plate table did not read: added; one it read and is gone: gone', async () => {
	const { plate } = await open((documents) => {
		const tables = block(documents, PLATE).provenance.secondary.tables;
		tables.splice(1, 1);
		documents['plate.zarr/A/01/0/tables/zarr.json'].attributes.tables = ['nuclei_ROI_table'];
	});
	assert.deepEqual(plate.fresh.added, [SECOND]);
	assert.deepEqual(plate.fresh.gone, [FIRST]);
	assert.equal(plate.fresh.read, 1);
	assert.equal(
		freshnessText(plate.fresh),
		'Out of date: of the nuclei_features tables, 1 table not in it, 1 table no longer there.'
	);
});

test('a table of another name or outside the node of the table is not added', () => {
	const table = { path: 'p.zarr/tables/t', parent: 'p.zarr', fractal: { provenance: { secondary: { tables: [{ path: 'p.zarr/A/1/0/tables/f', node: 'h' }] } } } };
	const tables = [
		table,
		{ path: 'p.zarr/A/1/0/tables/f', name: 'f', fractal: { hash: 'h' } },
		{ path: 'p.zarr/A/1/0/tables/g', name: 'g', fractal: { hash: 'h' } },
		{ path: 'q.zarr/A/1/0/tables/f', name: 'f', fractal: { hash: 'h' } }
	];
	assert.equal(freshness(table, { tables }).current, true);
});
