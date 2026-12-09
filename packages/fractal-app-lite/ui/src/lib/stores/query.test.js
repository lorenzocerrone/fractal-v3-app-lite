// Run with `node --test` (pixi run -e app ui-unit).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readQuery, writeQuery, historyMode, nodeKey, refOf, nothing } from './query.js';

test('a query names a selection, and a selection writes the same query', () => {
	const selection = { step: 'segment', node: 'plate.zarr/A/1/0|', run: null, job: null };
	const query = writeQuery(selection);
	assert.equal(query, '?step=segment&node=plate.zarr/A/1/0%7C');
	assert.deepEqual(readQuery(query), selection);
	assert.equal(writeQuery(nothing()), '');
	assert.deepEqual(readQuery(''), nothing());
});

test('the keys of a query have one order, and other keys are not read', () => {
	const query = writeQuery({ job: 'j', run: 'r', node: null, step: 's' });
	assert.equal(query, '?step=s&run=r&job=j');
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
