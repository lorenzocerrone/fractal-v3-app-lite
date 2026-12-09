// Run with `node --test` (pixi run -e app ui-unit).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { viewTarget, viewAddress, vizarrAddress } from './window.js';

test('what the viewer opens for a node', () => {
	const image = { type: 'image', path: 'plate.zarr/A/1/0', name: '0' };
	const label = { type: 'label', path: 'plate.zarr/A/1/0/labels/nuclei', name: 'nuclei' };
	assert.deepEqual(viewTarget(image), { path: 'plate.zarr/A/1/0', labels: null });
	assert.deepEqual(viewTarget({ type: 'plate', path: 'plate.zarr' }), { path: 'plate.zarr', labels: null });
	// A label opens its image, with the label on.
	assert.deepEqual(viewTarget(label, image), { path: 'plate.zarr/A/1/0', labels: 'nuclei' });
	// Not when the image has no data, is not known, or is not an image.
	assert.deepEqual(viewTarget(label, { ...image, state: 'no_data' }), { path: label.path, labels: null });
	assert.deepEqual(viewTarget(label), { path: label.path, labels: null });
	assert.deepEqual(viewTarget(label, { type: 'well', path: 'plate.zarr/A/1' }), { path: label.path, labels: null });
	// The name is the one of the folder, which is what vizarr knows. A label that
	// is not in the folder `labels` of the image opens alone.
	assert.deepEqual(viewTarget({ ...label, name: 'Nuclei of the well' }, image), { path: image.path, labels: 'nuclei' });
	for (const path of ['plate.zarr/A/1/0/masks/nuclei', 'plate.zarr/A/1/0/labels/a/b', 'plate.zarr/A/1/0/labels/', 'other.zarr/nuclei']) {
		assert.deepEqual(viewTarget({ ...label, path }, image), { path, labels: null }, path);
	}
	// An image is opened as itself, whatever it is inside.
	assert.deepEqual(viewTarget(image, { type: 'well', path: 'plate.zarr/A/1' }), { path: image.path, labels: null });
});

test('the address of the page of the viewer', () => {
	assert.equal(viewAddress('demo', { path: 'plate.zarr/A/1/0' }), '/view/demo?node=plate.zarr%2FA%2F1%2F0');
	assert.equal(
		viewAddress('my screen', { path: 'plate.zarr/A/1/0', labels: 'nuclei' }),
		'/view/my%20screen?node=plate.zarr%2FA%2F1%2F0&labels=nuclei'
	);
	// What the page reads back is what was given.
	const back = new URL(viewAddress('d', { path: 'a b#1.zarr/x?/50%', labels: 'my label&1' }), 'http://h');
	assert.equal(back.searchParams.get('node'), 'a b#1.zarr/x?/50%');
	assert.equal(back.searchParams.get('labels'), 'my label&1');
});

test('the address of vizarr for a node', () => {
	const source = 'http://127.0.0.1:5000/tok/my%20plate.zarr/A/1/0';
	const plain = new URL(vizarrAddress(source), 'http://h');
	assert.equal(plain.pathname, '/vizarr/index.html');
	assert.equal(plain.searchParams.get('source'), source); // the quoted path stays quoted
	assert.equal(plain.searchParams.has('show_labels'), false);
	assert.equal(new URL(vizarrAddress(source, 'nuclei'), 'http://h').searchParams.get('show_labels'), 'nuclei');
});
