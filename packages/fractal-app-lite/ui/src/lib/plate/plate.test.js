// Run with `node --test` (pixi run -e app ui-unit).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { placeOf, platesOf, wellOf, wellStates, legendOf } from './plate.js';
import { treeOf } from '../workspace/rows.js';

const node = (path, more = {}) => {
	const at = path.lastIndexOf('/');
	return {
		path,
		id: null,
		type: 'image',
		name: path.slice(at + 1),
		parent: path === '.' ? null : { path: at < 0 ? '.' : path.slice(0, at), id: null },
		...more
	};
};
// A well is a child of its plate, with a name of two parts.
const well = (path, row, column) => ({
	...node(path, { type: 'well' }),
	name: `${row}/${column}`,
	parent: { path: path.split('/')[0], id: null },
	fractal: { values: { row, column } }
});
const NODES = [
	node('.', { type: 'collection' }),
	node('plate.zarr', { type: 'plate' }),
	well('plate.zarr/B/10', 'B', '10'),
	well('plate.zarr/A/2', 'A', '2'),
	well('plate.zarr/A/10', 'A', '10'),
	node('plate.zarr/A/2/0', { owner: 'convert' }),
	node('plate.zarr/A/2/0/labels/nuclei', { type: 'label', owner: 'segment', parent: { path: 'plate.zarr/A/2/0', id: null } }),
	node('plate.zarr/A/10/0', { owner: 'convert', state: 'no_data' }),
	{ ...node('plate.zarr/B/10'), id: 'unit/0', type: 'auxiliary', name: '0', parent: { path: 'plate.zarr/B/10', id: null } }
];
const GHOSTS = [{ ...node('plate.zarr/B/10/0'), ghost: true }];

test('a well is placed by its values, or by its name', () => {
	assert.deepEqual(placeOf(well('p/A/1', 'C', '7')), { row: 'C', column: '7' });
	assert.deepEqual(placeOf(node('p/D/03', { type: 'well', name: 'D/03' })), { row: 'D', column: '03' });
	assert.deepEqual(placeOf({ ...node('p/D/03', { type: 'well' }), name: '03' }), { row: 'D', column: '03' });
	assert.equal(placeOf({ path: 'w', name: 'w' }), null);
});

test('the plates of a tree: rows and columns in order, the wells by their place', () => {
	const [plate, ...more] = platesOf(treeOf(NODES, GHOSTS));
	assert.equal(more.length, 0);
	assert.equal(plate.key, 'plate.zarr|');
	assert.deepEqual(plate.rows, ['A', 'B']);
	assert.deepEqual(plate.columns, ['2', '10']);
	assert.equal(plate.wells.get('B|10').key, 'plate.zarr/B/10|');
	assert.equal(plate.wells.has('B|2'), false);
	assert.deepEqual(platesOf(treeOf([node('.', { type: 'collection' })])), []);
});

test('the well of a node: itself, or the well above it', () => {
	const tree = treeOf(NODES, GHOSTS);
	assert.equal(wellOf(tree, 'plate.zarr/A/2/0/labels/nuclei|'), 'plate.zarr/A/2|');
	assert.equal(wellOf(tree, 'plate.zarr/B/10|unit/0'), 'plate.zarr/B/10|');
	assert.equal(wellOf(tree, 'plate.zarr/A/2|'), 'plate.zarr/A/2|');
	assert.equal(wellOf(tree, 'plate.zarr|'), null);
	assert.equal(wellOf(tree, 'nowhere|'), null);
});

test('the state of a well: what the marks inside it say, the jobs of the run first', () => {
	const tree = treeOf(NODES, GHOSTS);
	const plates = platesOf(tree);
	// No mark: a well with an image that has its data exists; a well whose image
	// has no data, or with no image, says nothing.
	const plain = wellStates(tree, plates);
	assert.equal(plain.get('plate.zarr/A/2|').state, 'exists');
	assert.equal(plain.get('plate.zarr/A/10|').state, null);
	assert.equal(plain.get('plate.zarr/B/10|').state, null);

	const marks = new Map([
		['plate.zarr/A/2/0|', { state: 'rerun' }],
		['plate.zarr/A/2/0/labels/nuclei|', { state: 'deleted' }],
		['plate.zarr/B/10/0|', { state: 'new' }],
		['plate.zarr/A/10/0|', { state: 'maybe' }],
		['plate.zarr|', { state: 'new' }] // above every well: in no well
	]);
	const found = wellStates(tree, plates, { marks });
	assert.equal(found.get('plate.zarr/A/2|').state, 'deleted');
	assert.deepEqual(found.get('plate.zarr/A/2|').counts, { rerun: 1, deleted: 1 });
	assert.equal(found.get('plate.zarr/A/2|').marked, 2);
	assert.equal(found.get('plate.zarr/B/10|').state, 'new');
	// "Maybe deleted" has the colour of a re-run.
	assert.equal(found.get('plate.zarr/A/10|').state, 'rerun');

	// A mark with no state (an input, a run) counts, and leaves the colour as it is.
	const named = wellStates(tree, plates, { marks: new Map([['plate.zarr/A/2/0|', { text: 'image' }]]) });
	assert.equal(named.get('plate.zarr/A/2|').marked, 1);
	assert.equal(named.get('plate.zarr/A/2|').state, 'exists');

	const jobs = [
		{ primary: { path: 'plate.zarr/B/10', id: 'unit/0' }, state: 'running' },
		{ primary: { path: 'plate.zarr/A/2/0', id: null }, state: 'failed' },
		{ primary: { path: 'plate.zarr/A/10/0', id: null }, state: 'done' }
	];
	const live = wellStates(tree, plates, { marks, jobs });
	assert.equal(live.get('plate.zarr/B/10|').state, 'running');
	assert.equal(live.get('plate.zarr/A/2|').state, 'failed');
	assert.equal(live.get('plate.zarr/A/10|').state, 'rerun');
	// A job that the user stopped, or a failure of the framework, is no failure of
	// a well: the well says what the next run does.
	const stopped = [{ primary: { path: 'plate.zarr/A/2/0', id: null }, state: 'failed', error: 'cancelled' }];
	assert.equal(wellStates(tree, plates, { marks, jobs: stopped }).get('plate.zarr/A/2|').state, 'deleted');
	assert.equal(wellStates(tree, plates, { marks, jobs, blame: false }).get('plate.zarr/A/2|').state, 'deleted');
	assert.equal(wellStates(tree, plates, { marks, jobs, blame: false }).get('plate.zarr/B/10|').state, 'running');
	assert.deepEqual(
		legendOf(live),
		[
			{ state: 'rerun', count: 1 },
			{ state: 'running', count: 1 },
			{ state: 'failed', count: 1 }
		]
	);
});
