import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatFragment, normalPath, parseFragment } from './fragment.js';

const base = 'http://127.0.0.1:51234/Xy_9-token';

test('a view goes through the fragment and back', () => {
	const view = {
		source: base,
		app: '',
		node: 'plate.zarr/A/01',
		table: 'plate.zarr/tables/big_features',
		view: { x: 'feat_0', filters: [{ kind: 'range', column: 'feat_1', min: 0.2, max: null }] },
		rest: [['later', 'kept']]
	};
	assert.deepEqual(parseFragment(formatFragment(view)), view);
});

test('the link of the app, with nothing encoded, reads the same', () => {
	assert.deepEqual(parseFragment(`#source=${base}&node=plate.zarr`), { source: base, app: '', node: 'plate.zarr', table: '', view: null, rest: [] });
});

test('no fragment is no source and no node', () => {
	assert.deepEqual(parseFragment(''), { source: '', app: '', node: '', table: '', view: null, rest: [] });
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
