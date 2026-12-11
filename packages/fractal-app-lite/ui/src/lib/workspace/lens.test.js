// Run with `node --test` (pixi run -e app ui-unit).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lensOf, LENSES } from './lens.js';
import { STATES } from '../words.js';
import { treeOf, rowsOf, above, windowOf } from './rows.js';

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
const NODES = [
	node('.', { type: 'collection' }),
	node('plate', { type: 'plate' }),
	node('plate/A', { type: 'well' }),
	node('plate/A/0', { owner: 'convert', output: 'image', job_mark: { run: 'r1', job: 'j1' } }),
	node('plate/A/0/label', { type: 'label', owner: 'segment', output: 'label', job_mark: { run: 'r2', job: 'j2' } }),
	node('plate/B', { type: 'well' }),
	{ ...node('plate/B'), id: 'unit/0', type: 'auxiliary', name: '0', parent: { path: 'plate/B', id: null } }
];
const fresh = (path, step, more = {}) => ({ ...node(path), role: null, output: 'image', step, ready: true, replaces: false, ...more });
const ANSWER = {
	preview: {
		deleted: [{ path: 'plate/A/0/label', id: null }],
		not_seen: [],
		overwrite: [{ path: 'plate/A/0', id: null }],
		maybe_overwrite: []
	},
	new: [
		fresh('plate/A/0', 'convert', { replaces: true }),
		fresh('plate/B/0', 'convert'),
		fresh('plate/B/0/label', 'segment', { type: 'label', output: 'label', ready: false })
	],
	new_more: 0,
	unpredicted: [{ step: 'measure', output: 'tables', type: 'table', jobs: 2 }],
	cleared: [],
	selected: {
		segment: { image: [['plate/A/0', null], ['plate/B/0', null]], well: [['plate/A', null]] },
		convert: { unit: [['plate/B', 'unit/0']] }
	}
};

test('the lenses of the menu', () => {
	assert.deepEqual(LENSES.map(([key]) => key), ['next', 'in', 'out', 'run', 'all']);
});

test('what the next run changes: the fate of a node that exists, and the nodes to come', () => {
	const found = lensOf({ kind: 'next' }, { answer: ANSWER, nodes: NODES });
	assert.equal(found.marks.get('plate/A/0/label|').state, 'deleted');
	assert.equal(found.marks.get('plate/A/0|').state, 'rerun');
	// A node that the run creates again is no second row: the node that exists has the mark.
	assert.deepEqual(found.ghosts.map((one) => one.path), ['plate/B/0', 'plate/B/0/label']);
	assert.ok(found.ghosts.every((one) => one.ghost));
	assert.equal(found.ghosts[0].owner, 'convert');
	assert.equal(found.marks.get('plate/B/0|').state, 'new');
	assert.equal(found.marks.get('plate/B/0/label|').state, 'queued');
	assert.deepEqual(found.counts, { deleted: 1, rerun: 1, new: 2, cleared: 0 });
	// The words of the states are the ones of the glossary.
	assert.equal(found.marks.get('plate/A/0|').text, STATES.rerun.word);
	assert.equal(found.words, `The next run: 2 new · 1 ${STATES.rerun.word} · 1 deleted.`);
	assert.deepEqual(found.notes, [
		'measure · tables: the task says which table nodes it creates when it runs (2 jobs).'
	]);
});

test('a node that no job can create again is deleted, in whatever group the preview has it', () => {
	const answer = {
		preview: { deleted: [], not_seen: [], overwrite: [{ path: 'plate/A/0', id: null }, { path: 'plate/A/0/label', id: null }], maybe_overwrite: [] },
		new: [fresh('plate/A/0', 'convert', { replaces: true })],
		gone: [{ path: 'plate/A/0/label', id: null }]
	};
	const found = lensOf({ kind: 'next' }, { answer, nodes: NODES });
	assert.equal(found.marks.get('plate/A/0|').state, 'rerun');
	assert.equal(found.marks.get('plate/A/0/label|').state, 'deleted');
	assert.deepEqual(found.counts, { rerun: 1, deleted: 1, new: 0, cleared: 0 });
});

test('a run that changes nothing, a temporary step, and no answer yet', () => {
	const quiet = { preview: { deleted: [], not_seen: [], overwrite: [], maybe_overwrite: [] }, new: [] };
	assert.equal(lensOf({ kind: 'next' }, { answer: quiet, nodes: NODES }).words, 'The next run changes no node.');
	const cleared = { ...quiet, cleared: [{ path: 'plate/A/0/label', id: null }], new_more: 3 };
	const found = lensOf({ kind: 'next' }, { answer: cleared, nodes: NODES });
	assert.equal(found.marks.get('plate/A/0/label|').state, 'cleared');
	assert.equal(found.words, 'The next run: 1 with their data removed.');
	assert.deepEqual(found.notes, ['3 more new nodes are not in the tree.']);
	const none = lensOf({ kind: 'next' }, { answer: null, nodes: NODES });
	assert.equal(none.words, '');
	assert.equal(none.marks.size, 0);
});

test('the inputs of the step: each node argument, or one', () => {
	const all = lensOf({ kind: 'in', argument: null }, { answer: ANSWER, nodes: NODES, step: 'segment' });
	assert.equal(all.marks.get('plate/A/0|').text, 'image');
	assert.equal(all.marks.get('plate/A|').text, 'well');
	// An input that an earlier step creates in the same run is in the tree too.
	assert.deepEqual(all.ghosts.map((one) => one.path), ['plate/B/0']);
	assert.equal(all.words, '3 nodes: the inputs of segment.');
	const one = lensOf({ kind: 'in', argument: 'well' }, { answer: ANSWER, nodes: NODES, step: 'segment' });
	assert.deepEqual([...one.marks.keys()], ['plate/A|']);
	assert.equal(one.words, '1 node: the well of segment.');
	const unit = lensOf({ kind: 'in' }, { answer: ANSWER, nodes: NODES, step: 'convert' });
	assert.deepEqual([...unit.marks.keys()], ['plate/B|unit/0']);
	assert.equal(lensOf({ kind: 'in' }, { answer: ANSWER, nodes: NODES }).words, 'No step is in the editor.');
	assert.equal(
		lensOf({ kind: 'in' }, { answer: ANSWER, nodes: NODES, step: 'scan_1', scan: true }).words,
		'scan_1 is a scan: it takes no node, it reads its source.'
	);
});

test('the outputs of the step: the nodes that it made, and the ones to come', () => {
	const found = lensOf({ kind: 'out' }, { answer: ANSWER, nodes: NODES, step: 'convert' });
	assert.equal(found.marks.get('plate/A/0|').text, 'image');
	assert.deepEqual(found.ghosts.map((one) => one.path), ['plate/B/0']);
	assert.equal(found.words, '1 node of convert · 1 more after the next run.');
	const none = lensOf({ kind: 'out' }, { answer: ANSWER, nodes: NODES, step: 'measure' });
	assert.equal(none.words, '0 nodes of measure.');
});

test('the nodes of a run, and no mark', () => {
	const found = lensOf({ kind: 'run' }, { nodes: NODES, run: { run: 'r2', number: 2 } });
	assert.deepEqual([...found.marks.keys()], ['plate/A/0/label|']);
	assert.equal(found.marks.get('plate/A/0/label|').text, 'run 2');
	assert.equal(found.words, '1 node of the run 2.');
	assert.equal(lensOf({ kind: 'run' }, { nodes: NODES }).words, 'No run is selected.');
	const plain = lensOf({ kind: 'all' }, { answer: ANSWER, nodes: NODES });
	assert.equal(plain.marks.size, 0);
	assert.deepEqual(plain.ghosts, []);
});

test('the rows of the tree, in its order', () => {
	const tree = treeOf(NODES);
	assert.equal(tree.root.path, '.');
	const rows = rowsOf(tree);
	assert.deepEqual(
		rows.map((row) => [row.key, row.depth]),
		[
			['.|', 0],
			['plate|', 1],
			['plate/A|', 2],
			['plate/A/0|', 3],
			['plate/A/0/label|', 4],
			['plate/B|', 2],
			['plate/B|unit/0', 3]
		]
	);
	assert.equal(rows[2].below, 1);
	const closed = rowsOf(tree, { collapsed: new Set(['plate/A|']) });
	assert.deepEqual(closed.map((row) => row.key), ['.|', 'plate|', 'plate/A|', 'plate/B|', 'plate/B|unit/0']);
	assert.ok(closed[2].closed);
	assert.deepEqual(rowsOf(treeOf([])), []);
});

test('a node that does not exist yet has its place in the tree', () => {
	const found = lensOf({ kind: 'next' }, { answer: ANSWER, nodes: NODES });
	const tree = treeOf(NODES, found.ghosts);
	const rows = rowsOf(tree, { marks: found.marks });
	const keys = rows.map((row) => row.key);
	// A node of the path comes before a node with an id, as in the tree of the nodes.
	assert.deepEqual(keys.slice(5), ['plate/B|', 'plate/B/0|', 'plate/B/0/label|', 'plate/B|unit/0']);
	const ghost = rows.find((row) => row.key === 'plate/B/0|');
	assert.ok(ghost.node.ghost);
	assert.equal(ghost.mark.state, 'new');
	// A row says how many marked nodes its node holds: a closed node shows it.
	const closed = rowsOf(tree, { marks: found.marks, collapsed: new Set(['plate/B|', 'plate/A|']) });
	assert.deepEqual(
		closed.map((row) => [row.key, row.marked]),
		[['.|', 4], ['plate|', 4], ['plate/A|', 2], ['plate/B|', 2]]
	);
	// The node that exists wins over a node to come with the same key.
	const twice = treeOf(NODES, [{ ...node('plate/A/0'), ghost: true }]);
	assert.equal(twice.byKey.get('plate/A/0|').ghost, undefined);
});

test('only the marked nodes, with the nodes above them', () => {
	const found = lensOf({ kind: 'next' }, { answer: ANSWER, nodes: NODES });
	const tree = treeOf(NODES, found.ghosts);
	const rows = rowsOf(tree, { marks: found.marks, only: true, collapsed: new Set(['plate|']) });
	assert.deepEqual(
		rows.map((row) => row.key),
		['.|', 'plate|', 'plate/A|', 'plate/A/0|', 'plate/A/0/label|', 'plate/B|', 'plate/B/0|', 'plate/B/0/label|']
	);
	// With no mark, the root alone is left.
	assert.deepEqual(rowsOf(tree, { only: true }).map((row) => row.key), ['.|']);
});

test('the way to a node, and the window of a long list', () => {
	const tree = treeOf(NODES);
	assert.deepEqual(above(tree, 'plate/A/0/label|'), ['plate/A/0|', 'plate/A|', 'plate|', '.|']);
	assert.deepEqual(above(tree, 'nothing|'), []);
	assert.deepEqual(windowOf(1000, { top: 0, height: 220, row: 22, more: 5 }), { first: 0, last: 15, before: 0, after: 985 * 22 });
	assert.deepEqual(windowOf(1000, { top: 2200, height: 220, row: 22, more: 5 }), { first: 95, last: 115, before: 95 * 22, after: 885 * 22 });
	assert.deepEqual(windowOf(10, { top: 0, height: 2000 }), { first: 0, last: 10, before: 0, after: 0 });
});
