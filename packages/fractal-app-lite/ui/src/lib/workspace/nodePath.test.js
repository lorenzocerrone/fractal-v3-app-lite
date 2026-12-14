// Run with `node --test` (pixi run -e app ui-unit).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { absolutePath, rootOf } from './nodePath.js';

test('the absolute path of a node is the folder of its dataset, then its path', () => {
	assert.equal(absolutePath('/data/screen', 'plate.zarr/A/1/0'), '/data/screen/plate.zarr/A/1/0');
	assert.equal(absolutePath('/data/screen/', 'plate.zarr'), '/data/screen/plate.zarr');
	assert.equal(rootOf('/data/screen'), '/data/screen/');
});

test('a folder of Windows keeps its separator', () => {
	assert.equal(absolutePath('C:\\data\\screen', 'plate.zarr/A/1'), 'C:\\data\\screen\\plate.zarr\\A\\1');
});

test('with no folder, the path of the node alone', () => {
	assert.equal(absolutePath(null, 'plate.zarr/A/1/0'), 'plate.zarr/A/1/0');
	assert.equal(absolutePath('', 'plate.zarr'), 'plate.zarr');
	assert.equal(rootOf(undefined), '');
});
