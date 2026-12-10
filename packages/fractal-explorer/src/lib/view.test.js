import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { openCatalogue } from './catalogue/v05.js';
import { completeView, edgeWells, explorable, filterText, tableSpec } from 'explorer-core/lib/view.js';

const source = 'http://127.0.0.1:51234/the-token';
const spike = JSON.parse(readFileSync(new URL('./catalogue/testdata/spike.json', import.meta.url), 'utf8'));
const fetch = async (url) => {
	const path = url.slice(source.length + 1);
	return path in spike ? new Response(JSON.stringify(spike[path])) : new Response('', { status: 404 });
};
const catalogue = await openCatalogue({ source, fetch });

test('the plate table and the image tables of one name can be explored; ROI tables cannot', () => {
	assert.deepEqual(
		explorable(catalogue).map(({ key, count }) => [key, count]),
		[
			['plate.zarr/tables/big_features', 1],
			['images:nuclei_features', 2]
		]
	);
});

test('the image tables of one name, each with the place of its image', () => {
	const spec = tableSpec(catalogue, 'images:nuclei_features');
	assert.equal(spec.source, source);
	assert.deepEqual(
		spec.tables.map((table) => [table.path, table.format, table.place]),
		[
			['plate.zarr/A/01/0/tables/nuclei_features', 'AnnData', { row: 'A', column: '01', path_in_well: '0' }],
			['plate.zarr/A/02/0/tables/nuclei_features', 'AnnData', { row: 'A', column: '02', path_in_well: '0' }]
		]
	);
	assert.equal(tableSpec(catalogue, 'plate.zarr/tables/big_features').tables[0].format, 'Parquet');
	assert.throws(() => tableSpec(catalogue, 'plate.zarr/A/01/0/tables/nuclei_ROI_table'), /not a feature table/);
});

test('a view gets the first features, and loses what the table does not have', () => {
	const columns = [
		{ name: 'label', kind: 'number' },
		{ name: 'row', kind: 'text' },
		{ name: 'column', kind: 'number' },
		{ name: 'area', kind: 'number' },
		{ name: 'mean', kind: 'number' }
	];
	assert.deepEqual(completeView(null, columns, 'label'), { x: 'area', y: 'mean', hist: 'area', heat: 'area', stat: 'mean', filters: [], well: null });
	const kept = completeView(
		{ y: 'area', stat: 'median', filters: [{ kind: 'range', column: 'gone' }, { kind: 'values', column: 'well', values: ['A01'] }] },
		columns,
		'label'
	);
	assert.equal(kept.y, 'area');
	assert.equal(kept.stat, 'median');
	assert.deepEqual(kept.filters, [{ kind: 'values', column: 'well', values: ['A01'] }]);
});

test('a filter in words, and the edge of a plate', () => {
	assert.equal(filterText({ kind: 'range', column: 'area', min: 1.23456, max: null }), '1.235 ≤ area ≤ …');
	assert.equal(filterText({ kind: 'values', column: 'well', values: ['A01'], exclude: true }), 'well not in {A01}');
	assert.equal(edgeWells(['A', 'B', 'C'], [1, 2, 3]).length, 8);
});

test('a table with conditions: the table by the first one, no colour; what the table has stays', async () => {
	const { completeView } = await import('explorer-core/lib/view.js');
	const columns = [
		{ name: 'area', kind: 'number', where: 'p' },
		{ name: 'drug', kind: 'text', where: 'condition' },
		{ name: 'dose', kind: 'text', where: 'condition' }
	];
	const view = completeView({}, columns, 'label');
	assert.equal(view.by, 'drug');
	assert.equal(view.color, null);
	const kept = completeView({ by: 'dose', color: 'drug' }, columns, 'label');
	assert.deepEqual([kept.by, kept.color], ['dose', 'drug']);
	const lost = completeView({ by: 'gone', color: 'gone' }, columns, 'label');
	assert.deepEqual([lost.by, lost.color], ['drug', null]);
});
