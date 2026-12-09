// Run with `node --test` (pixi run -e app ui-unit).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
	quoted, zarrOf, imageOf, viewOf, axesOf, sizeOf, levelFor, nearestLevel, matching, channelsOf, rgbOf, rangeOf, labelColour, paintLabels, planeOf,
	imagesIn, labelsOf, gridOf
} from './planes.js';

test('a path as a part of an address', () => {
	assert.equal(quoted('/plate.zarr/A/1/0/zarr.json'), '/plate.zarr/A/1/0/zarr.json');
	assert.equal(quoted('my plate#1.zarr/A?/50%'), 'my%20plate%231.zarr/A%3F/50%25');
	assert.equal(zarrOf('0.5'), 3);
	assert.equal(zarrOf('0.4'), 2);
	assert.equal(zarrOf('0.1'), 2);
	assert.equal(zarrOf('0.6'), null);
	assert.equal(zarrOf(undefined), null);
});

test('the image that a group describes', () => {
	const multiscales = [{ axes: [{ name: 'y' }, { name: 'x' }], datasets: [{ path: '0' }, { path: 1 }] }];
	const omero = { channels: [] };
	// Version 0.5 keeps it under `ome`, an older one beside the rest.
	for (const attributes of [{ ome: { multiscales, omero } }, { multiscales, omero }]) {
		const found = imageOf(attributes, 2);
		assert.deepEqual(found.paths, ['0', '1']);
		assert.deepEqual(found.multiscale.axes, [{ name: 'y' }, { name: 'x' }]);
		assert.equal(found.omero, omero);
	}
	// The first versions: no axis is named, or only its name.
	assert.deepEqual(imageOf({ multiscales: [{ datasets: [{ path: '0' }] }] }, 5).multiscale.axes.map((one) => one.name), ['t', 'c', 'z', 'y', 'x']);
	assert.deepEqual(imageOf({ multiscales: [{ datasets: [{ path: '0' }] }] }, 3).multiscale.axes.map((one) => one.name), ['z', 'y', 'x']);
	assert.deepEqual(imageOf({ multiscales: [{ axes: ['c', 'y', 'x'], datasets: [{ path: '0' }] }] }, 3).multiscale.axes, [
		{ name: 'c' },
		{ name: 'y' },
		{ name: 'x' }
	]);
	assert.equal(imageOf({ multiscales }, 2).omero, null);
	// A group that is no image: a plate, a well, or nothing.
	for (const attributes of [{ ome: { plate: {} } }, {}, null, { multiscales: [{ datasets: [] }] }]) {
		assert.throws(() => imageOf(attributes, 2), /describes no image/);
	}
});

test('what the viewer shows for a node', () => {
	assert.equal(viewOf({ type: 'image' }).kind, 'image');
	assert.equal(viewOf({ type: 'label' }).kind, 'image');
	assert.equal(viewOf({ type: 'plate' }).kind, 'grid');
	assert.equal(viewOf({ type: 'well' }).kind, 'grid');
	assert.deepEqual(viewOf({ type: 'table' }), { kind: null, why: '' });
	assert.match(viewOf({ type: 'image', state: 'no_data' }).why, /was removed/);
	assert.match(viewOf({ type: 'image', ghost: true }).why, /does not exist yet/);
	assert.equal(viewOf(null).kind, null);
});

test('the level of a pyramid to read', () => {
	const axes = axesOf({ axes: [{ name: 'C' }, { name: 'z' }, { name: 'y' }, { name: 'x' }] });
	assert.deepEqual(axes, ['c', 'z', 'y', 'x']);
	const shapes = [[3, 9, 2160, 2560], [3, 9, 1080, 1280], [3, 9, 540, 640]];
	assert.equal(sizeOf(axes, shapes[0], 'z'), 9);
	assert.equal(sizeOf(axes, shapes[0], 't'), 1);
	assert.equal(levelFor(axes, shapes), 2);
	assert.equal(levelFor(axes, shapes, 2000), 1);
	assert.equal(levelFor(axes, shapes, 5000), 0);
	assert.equal(levelFor(axes, shapes, 100), 2); // none is that small: the coarsest
	assert.equal(levelFor(['y', 'x'], [[128, 128], [64, 64]]), 0);
	assert.equal(levelFor(axes, undefined), 0);
	// The level of a label that goes with a level of its image.
	assert.equal(nearestLevel(axes, shapes, 1280), 1);
	assert.equal(nearestLevel(axes, shapes, 600), 2);
	assert.equal(nearestLevel(axes, shapes, 9000), 0);
	assert.equal(nearestLevel(['y', 'x'], undefined, 10), 0);
	// The plane of a label for a plane of its image.
	assert.equal(matching(4, 9, 9), 4);
	assert.equal(matching(8, 9, 3), 2);
	assert.equal(matching(4, 9, 1), 0);
	assert.equal(matching(0, 1, 5), 0);
});

test('the channels of an image', () => {
	const omero = {
		channels: [
			{ color: '00ffa1', label: '488', active: true, window: { start: 1705, end: 12918, min: 0, max: 65535 } },
			{ color: 'nothing', active: false, window: {} }
		]
	};
	const found = channelsOf(omero, 3);
	assert.deepEqual(found[0], { label: '488', color: '00FFA1', active: true, start: 1705, end: 12918 });
	assert.deepEqual(found[1], { label: 'channel 1', color: '00FF00', active: false, start: null, end: null });
	assert.equal(found[2].active, true);
	// No block: one channel is grey, and of many the first three show.
	assert.deepEqual(channelsOf(null, 1), [{ label: 'channel 0', color: 'FFFFFF', active: true, start: null, end: null }]);
	assert.deepEqual(channelsOf(undefined, 5).map((one) => one.active), [true, true, true, false, false]);
	assert.equal(channelsOf(null, 0).length, 1);
	assert.deepEqual(channelsOf(null, 3).map((one) => one.color), ['FF0000', '00FF00', '0000FF']);
	assert.deepEqual(channelsOf(null, 2).map((one) => one.color), ['00FF00', 'FF00FF']);
});

test('the colour and the range of a channel', () => {
	assert.deepEqual(rgbOf('00FFA1'), [0, 255, 161]);
	assert.deepEqual(rgbOf('ffffff'), [255, 255, 255]);
	// A side that is empty is the least or the most of the plane.
	assert.deepEqual(rangeOf({ start: null, end: null }, 110, 3000), [110, 3000]);
	assert.deepEqual(rangeOf({ start: 500, end: null }, 110, 3000), [500, 3000]);
	assert.deepEqual(rangeOf({ start: null, end: 900 }, 110, 3000), [110, 900]);
	assert.deepEqual(rangeOf({ start: 0, end: 65535 }, 110, 3000), [0, 65535]);
	// A top that is not above the bottom, and a plane with one value.
	assert.deepEqual(rangeOf({ start: 900, end: 100 }, 110, 3000), [900, 901]);
	assert.deepEqual(rangeOf({ start: null, end: 5 }, 110, 3000), [110, 111]);
	assert.deepEqual(rangeOf({ start: null, end: null }, 7, 7), [7, 8]);
});

test('the colours of a label', () => {
	assert.deepEqual(labelColour(0), [0, 0, 0]);
	assert.deepEqual(labelColour(7), labelColour(7));
	assert.deepEqual(labelColour(7n), labelColour(7));
	for (let id = 1; id < 200; id++) {
		const colour = labelColour(id);
		assert.equal(Math.max(...colour), 255, `the object ${id} is bright`);
		assert.notDeepEqual(colour, labelColour(id + 1), `${id} and its neighbour differ`);
	}
	const { pixels, objects } = paintLabels(new Uint32Array([0, 3, 3, 9]), 128);
	assert.equal(objects, 2);
	assert.deepEqual([...pixels.slice(0, 4)], [0, 0, 0, 0]);
	assert.deepEqual([...pixels.slice(4, 8)], [...labelColour(3), 128]);
	assert.deepEqual([...pixels.slice(4, 8)], [...pixels.slice(8, 12)]);
	assert.deepEqual([...pixels.slice(12, 15)], labelColour(9));
	assert.equal(paintLabels(new BigUint64Array([0n, 5n])).objects, 1);
});

test('one plane of an array', () => {
	assert.deepEqual(planeOf(['c', 'z', 'y', 'x'], [3, 9, 500, 500], { z: 4, c: 1 }), [1, 4, null, null]);
	assert.deepEqual(planeOf(['z', 'y', 'x'], [9, 500, 500], { z: 40 }), [8, null, null]);
	assert.deepEqual(planeOf(['t', 'c', 'z', 'y', 'x'], [2, 1, 1, 8, 8], { t: 1 }), [1, 0, 0, null, null]);
	assert.deepEqual(planeOf(['y', 'x'], [8, 8]), [null, null]);
});

const NODES = [
	{ type: 'plate', path: 'plate.zarr' },
	{ type: 'well', path: 'plate.zarr/B/10' },
	{ type: 'well', path: 'plate.zarr/B/2' },
	{ type: 'well', path: 'plate.zarr/A/2' },
	{ type: 'image', path: 'plate.zarr/B/2/1' },
	{ type: 'image', path: 'plate.zarr/B/2/0' },
	{ type: 'image', path: 'plate.zarr/B/10/0', state: 'no_data' },
	{ type: 'label', path: 'plate.zarr/B/2/0/labels/nuclei', parent: { path: 'plate.zarr/B/2/0' } },
	{ type: 'label', path: 'plate.zarr/B/2/0/labels/cells', parent: { path: 'plate.zarr/B/2/0' } },
	{ type: 'label', path: 'plate.zarr/B/2/1/labels/nuclei', parent: { path: 'plate.zarr/B/2/1' } },
	{ type: 'image', path: 'plate.zarr.other/B/2/0' },
	{ type: 'well', path: 'other.zarr/C/1' }
];

test('the images and the labels inside a node', () => {
	assert.deepEqual(imagesIn(NODES, 'plate.zarr/B/2').map((one) => one.path), ['plate.zarr/B/2/0', 'plate.zarr/B/2/1']);
	assert.deepEqual(imagesIn(NODES, 'plate.zarr').length, 2); // not the one with no data, not the other plate
	assert.deepEqual(labelsOf(NODES, 'plate.zarr/B/2/0').map((one) => one.path), [
		'plate.zarr/B/2/0/labels/cells',
		'plate.zarr/B/2/0/labels/nuclei'
	]);
	assert.deepEqual(labelsOf(NODES, 'plate.zarr/B/2'), []);
});

test('the wells of a plate as a grid', () => {
	const grid = gridOf(NODES, 'plate.zarr');
	assert.deepEqual(grid.rows, ['A', 'B']);
	assert.deepEqual(grid.columns, ['2', '10']); // by number, not by letter
	assert.equal(grid.cells.get('B/2').image.path, 'plate.zarr/B/2/0');
	assert.equal(grid.cells.get('B/2').images, 2);
	assert.equal(grid.cells.get('B/10').image, null);
	assert.equal(grid.cells.get('A/2').image, null);
	assert.equal(grid.cells.has('A/10'), false);
	assert.equal(grid.cells.size, 3);
});
