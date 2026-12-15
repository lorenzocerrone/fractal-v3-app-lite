// Run with `node --test` (pixi run -e app ui-unit).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
	readQuery,
	writeQuery,
	historyMode,
	nodeKey,
	refOf,
	nothing,
	showOf,
	centreOf,
	relatedOf,
	withOf,
	sidesOfWith
} from './query.js';

test('a query names a selection, and a selection writes the same query', () => {
	const selection = { ...nothing(), step: 'segment', node: 'plate.zarr/A/1/0|' };
	const query = writeQuery(selection);
	assert.equal(query, '?step=segment&node=plate.zarr/A/1/0%7C');
	assert.deepEqual(readQuery(query), selection);
	assert.equal(writeQuery(nothing()), '');
	assert.deepEqual(readQuery(''), nothing());
});

test('the keys of a query have one order, and other keys are not read', () => {
	const query = writeQuery({ with: 'v1..v2', job: 'j', run: 'r', node: null, step: 's', show: 'run' });
	assert.equal(query, '?show=run&step=s&run=r&job=j&with=v1..v2');
	assert.deepEqual(readQuery('?other=1&step=a b'), { ...nothing(), step: 'a b' });
});

test('a name with a sign of a query comes back as it was', () => {
	const selection = { ...nothing(), step: 'a&b=c #1', node: 'p?/q|id 1' };
	assert.deepEqual(readQuery(writeQuery(selection)), selection);
});

test('the key of a node and its reference', () => {
	assert.equal(nodeKey({ path: 'plate.zarr/A/1', id: null }), 'plate.zarr/A/1|');
	assert.deepEqual(refOf('plate.zarr/A/1|'), { path: 'plate.zarr/A/1', id: null });
	assert.deepEqual(refOf(nodeKey({ path: 'a|b', id: 'row 3' })), { path: 'a|b', id: 'row 3' });
});

test('a step or a run is a place in the history, a node or a job is not', () => {
	const at = { ...nothing(), step: 'convert' };
	assert.equal(historyMode(at, at), 'none');
	assert.equal(historyMode(at, { ...at, step: 'segment' }), 'push');
	assert.equal(historyMode(at, { ...at, run: 'r1' }), 'push');
	assert.equal(historyMode(at, { ...at, node: 'n|' }), 'replace');
	assert.equal(historyMode(at, { ...at, job: 'j' }), 'replace');
});

test('a link is a place, and a push soon after a push takes its place', () => {
	const at = { ...nothing(), step: 'convert' };
	assert.equal(historyMode(at, { ...at, node: 'n|' }, { link: true }), 'push');
	assert.equal(historyMode(at, { ...at, step: 'segment' }, { sincePush: 120 }), 'replace');
	assert.equal(historyMode(at, { ...at, step: 'segment' }, { sincePush: 900 }), 'push');
});

test('the centre shows what `show` names, and the step with none', () => {
	assert.equal(showOf(nothing()), 'step');
	assert.equal(showOf({ ...nothing(), show: 'history' }), 'history');
	const query = '?show=comparison&step=segment&comparison=c3';
	assert.deepEqual(readQuery(query), { ...nothing(), show: 'comparison', step: 'segment', comparison: 'c3' });
	assert.equal(writeQuery(readQuery(query)), query);
	// A kind that the page does not know is no kind: the step.
	assert.equal(readQuery('?show=other&step=a').show, null);
});

test('the two sides of the changes in one key', () => {
	assert.equal(withOf('v2', 'r-14'), 'v2..r-14');
	assert.deepEqual(sidesOfWith(withOf('v2', 'r-14')), ['v2', 'r-14']);
	assert.deepEqual(readQuery(writeQuery({ ...nothing(), show: 'changes', with: 'v2..now' })).with, 'v2..now');
	for (const wrong of [null, '', 'v2', '..v2', 'v2..']) assert.equal(sidesOfWith(wrong), null);
});

test('what is in the centre: a kind whose view is not built shows the step', () => {
	const at = { ...nothing(), show: 'node', step: 'segment', node: 'p|', run: 'r1' };
	assert.deepEqual(centreOf(at, []), { kind: 'step', id: 'segment' });
	assert.deepEqual(centreOf(at, ['node']), { kind: 'node', id: 'p|' });
	assert.deepEqual(centreOf({ ...at, show: 'run' }, ['run']), { kind: 'run', id: 'r1' });
	assert.deepEqual(centreOf({ ...at, show: 'workflow' }, ['workflow']), { kind: 'workflow', id: null });
	assert.deepEqual(centreOf({ ...at, show: 'changes', with: 'v1..v2' }, ['changes']), { kind: 'changes', id: 'v1..v2' });
	// The step of the editor, when the page chose one that the selection does not name.
	assert.deepEqual(centreOf(nothing(), ['node'], 'convert'), { kind: 'step', id: 'convert' });
});

test('what is related to the centre: the step of a node, the sides of a comparison', () => {
	const nodes = [
		{ path: 'p/A/1/0', id: null, owner: 'convert' },
		{ path: 'p/A/1/0/labels/a', id: null, owner: 'segment' },
		{ path: 'p/A/1/0/labels/b', id: null, owner: 'segment' },
		{ path: 'p/A/1/0/labels/c', id: null }
	];
	const comparisons = [{ id: 'c3', image: 'p/A/1/0', a: { node: 'p/A/1/0/labels/a' }, b: { node: 'p/A/1/0/labels/c' } }];
	const none = { steps: [], nodes: [] };
	assert.deepEqual(relatedOf({ kind: 'node', id: 'p/A/1/0|' }, { nodes }), { steps: ['convert'], nodes: [] });
	assert.deepEqual(relatedOf({ kind: 'node', id: 'p/A/1/0/labels/c|' }, { nodes }), none);
	assert.deepEqual(relatedOf({ kind: 'comparison', id: 'c3' }, { nodes, comparisons }), {
		steps: ['segment'],
		nodes: ['p/A/1/0/labels/a|', 'p/A/1/0/labels/c|']
	});
	assert.deepEqual(relatedOf({ kind: 'comparison', id: 'c9' }, { nodes, comparisons }), none);
	assert.deepEqual(relatedOf({ kind: 'step', id: 'segment' }, { nodes }), none);
	// A node that the next run makes again has no owner: its task tells its step.
	const again = [{ path: 'p/A/1/0/labels/d', id: null, provenance: { task: { package: 'x', name: 'seg' } } }];
	const steps = [{ id: 'convert', task: { package: 'x', name: 'convert' } }, { id: 'segment', task: { package: 'x', name: 'seg' } }];
	assert.deepEqual(relatedOf({ kind: 'node', id: 'p/A/1/0/labels/d|' }, { nodes: again, steps }), { steps: ['segment'], nodes: [] });
	assert.deepEqual(relatedOf({ kind: 'node', id: 'p/A/1/0/labels/d|' }, { nodes: again }), none);
});

test('another view of the centre is a place in the history', () => {
	const at = { ...nothing(), step: 'convert' };
	assert.equal(historyMode(at, { ...at, show: 'workflow' }), 'push');
	assert.equal(historyMode({ ...at, show: 'workflow' }, at), 'push');
	// No `show` is the step: naming it is no other place.
	assert.equal(historyMode(at, { ...at, show: 'step' }), 'replace');
	assert.equal(historyMode(at, { ...at, comparison: 'c3' }), 'push');
	assert.equal(historyMode(at, { ...at, with: 'v1..v2' }), 'push');
	assert.equal(historyMode(at, { ...at, show: 'run' }, { sincePush: 120 }), 'replace');
});
