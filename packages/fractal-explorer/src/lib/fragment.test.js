import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatFragment, normalPath, parseFragment } from './fragment.js';

const base = 'http://127.0.0.1:51234/Xy_9-token';

test('a view goes through the fragment and back', () => {
	const view = {
		source: base,
		app: '',
		tree: null,
		node: 'plate.zarr/A/01',
		table: 'plate.zarr/tables/big_features',
		view: { x: 'feat_0', filters: [{ kind: 'range', column: 'feat_1', min: 0.2, max: null }] },
		rest: [['later', 'kept']]
	};
	assert.deepEqual(parseFragment(formatFragment(view)), view);
});

test('the link of the app, with nothing encoded, reads the same', () => {
	assert.deepEqual(parseFragment(`#source=${base}&node=plate.zarr`), { source: base, app: '', node: 'plate.zarr', table: '', view: null, tree: null, rest: [] });
});

test('no fragment is no source and no node', () => {
	assert.deepEqual(parseFragment(''), { source: '', app: '', node: '', table: '', view: null, tree: null, rest: [] });
	assert.equal(parseFragment('#table=t&view=not-json').view, null);
	assert.equal(formatFragment({ source: '', node: '' }), '');
});

test('a path of a node has one normal form', () => {
	assert.equal(normalPath('/plate.zarr//A/./01/'), 'plate.zarr/A/01');
	assert.equal(normalPath(undefined), '');
});

test('in the app: the dataset, and never the address of its files', () => {
	const view = parseFragment('#app=my%20screen&node=plate.zarr&table=images%3Afeatures');
	assert.equal(view.app, 'my screen');
	assert.equal(view.source, '');
	const hash = formatFragment({ ...view, source: 'http://127.0.0.1:9000/token', view: { x: 'area' } });
	assert.equal(hash, '#app=my+screen&node=plate.zarr&table=images%3Afeatures&view=%7B%22x%22%3A%22area%22%7D');
});

test('the tree: on a node, or on the dataset; not with a table', () => {
	const at = parseFragment('#source=http%3A%2F%2Fh%2Fd&tree=plate.zarr%2FA%2F01');
	assert.equal(at.tree, 'plate.zarr/A/01');
	assert.equal(formatFragment(at), '#source=http%3A%2F%2Fh%2Fd&tree=plate.zarr%2FA%2F01');
	assert.equal(parseFragment('#source=x&tree=').tree, '');
	assert.equal(formatFragment({ source: 'x', tree: '' }), '#source=x&tree=');
	assert.equal(formatFragment({ source: 'x', table: 't', tree: '' }), '#source=x&table=t');
	assert.equal(parseFragment('#source=x').tree, null);
});
