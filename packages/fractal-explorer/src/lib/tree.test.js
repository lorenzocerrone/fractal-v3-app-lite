import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { openCatalogue } from './catalogue/v05.js';
import { buildTree, holds, openAt, recordOf, rows, trail } from 'explorer-core/lib/tree.js';

// The documents of the spike, as the catalogue tests read them.
const source = 'http://127.0.0.1:51234/the-token';
const documents = JSON.parse(readFileSync(new URL('./catalogue/testdata/spike.json', import.meta.url), 'utf8'));
const fetch = async (url) => {
	const path = url.slice(source.length + 1);
	return path in documents ? new Response(JSON.stringify(documents[path])) : new Response('', { status: 404 });
};
const spike = () => openCatalogue({ source, fetch });
const shown = (list) => list.map(({ node, depth }) => `${'  '.repeat(depth)}${node.kind} ${node.label}`);

test('the tree of the spike: the dataset, its plate and its tables, the wells, the images, their labels and tables', async () => {
	const root = buildTree(await spike());
	const everything = new Set([...(function* all(node) {
		yield node.id;
		for (const child of node.children) yield* all(child);
	})(root)]);
	assert.deepEqual(shown(rows(root, { open: everything })), [
		'dataset spike',
		'  plate plate.zarr',
		'    group tables',
		'      table big_features',
		'    well A/01',
		'      image 0',
		'        label nuclei',
		'        group tables',
		'          table nuclei_features',
		'          table nuclei_ROI_table',
		'    well A/02',
		'      image 0',
		'        label nuclei',
		'        group tables',
		'          table nuclei_features',
		'          table nuclei_ROI_table'
	]);
	assert.equal(root.meta, '1 node');
	assert.equal(root.children[0].meta, '2 wells · 1 × 2');
});

test('at first, the path to the chosen node is open; a search opens what matches, and the nodes above it', async () => {
	const root = buildTree(await spike());
	assert.deepEqual(shown(rows(root, { open: openAt(root, 'plate.zarr/A/02/0') })), [
		'dataset spike',
		'  plate plate.zarr',
		'    group tables',
		'    well A/01',
		'    well A/02',
		'      image 0'
	]);
	assert.deepEqual(shown(rows(root, { open: new Set(), query: 'ROI' })), [
		'dataset spike',
		'  plate plate.zarr',
		'    well A/01',
		'      image 0',
		'        group tables',
		'          table nuclei_ROI_table',
		'    well A/02',
		'      image 0',
		'        group tables',
		'          table nuclei_ROI_table'
	]);
});

test('a hidden kind is skipped and its children move up', async () => {
	const root = buildTree(await spike());
	const open = openAt(root, 'plate.zarr/A/01/0/tables/nuclei_features');
	assert.deepEqual(shown(rows(root, { open, hidden: new Set(['well', 'table']) })), [
		'dataset spike',
		'  plate plate.zarr',
		'    group tables',
		'    image 0',
		'      label nuclei',
		'      group tables'
	]);
});

test('the record of a node: its kind, its task and parameters, its run; what it holds', async () => {
	const root = buildTree(await spike());
	const [, plate] = trail(root, 'plate.zarr');
	assert.deepEqual(holds(plate), [
		['Wells', '2'],
		['Tables', '1']
	]);
	const table = trail(root, 'plate.zarr/tables/big_features').at(-1);
	const record = Object.fromEntries(recordOf(table));
	assert.equal(record.kind, 'table');
	assert.equal(record.table, 'feature');
	assert.equal(record.format, 'Parquet');
	assert.equal(record.task, 'spike-tasks plate_table 0.1.0');
	assert.match(record.parameters, /table_name="big_features"/);
	const label = trail(root, 'plate.zarr/A/01/0/labels/nuclei').at(-1);
	assert.deepEqual(Object.fromEntries(recordOf(label)), { kind: 'label', path: 'plate.zarr/A/01/0/labels/nuclei', 'Fractal block': 'none' });
	const read = { role: 'label', provenance: { task: { package: 'p', name: 'segment', version: '1' }, parameters: {} } };
	assert.equal(Object.fromEntries(recordOf(label, read)).task, 'p segment 1');
});
