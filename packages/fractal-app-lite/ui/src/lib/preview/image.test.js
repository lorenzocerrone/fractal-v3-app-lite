// Run with `node --test` (pixi run -e app ui-unit).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
	LIMIT,
	multiscalesOf,
	channelsOf,
	levelsOf,
	axesOf,
	planeOf,
	tooLarge,
	selectionOf,
	channelOf,
	rangeOf,
	greys,
	outlines,
	rgbOf,
	imageOfLabel,
	factorOf,
	enlarge
} from './image.js';

const MULTISCALE = {
	axes: [{ name: 'c' }, { name: 'z' }, { name: 'y' }, { name: 'x' }],
	datasets: [{ path: '0' }, { path: '1' }, { path: '2' }]
};

test('the multiscales of OME-Zarr 0.5 and of 0.4, and none', () => {
	assert.equal(multiscalesOf({ ome: { multiscales: [MULTISCALE] } }), MULTISCALE);
	assert.equal(multiscalesOf({ multiscales: [MULTISCALE] }), MULTISCALE);
	assert.equal(multiscalesOf({ ome: { multiscales: [] } }), null);
	assert.equal(multiscalesOf({ multiscales: [{ datasets: [] }] }), null);
	assert.equal(multiscalesOf({}), null);
	assert.equal(multiscalesOf(undefined), null);
});

test('the channels, in 0.5 and in 0.4', () => {
	assert.deepEqual(channelsOf({ ome: { omero: { channels: [{ label: 'DAPI' }] } } }), [{ label: 'DAPI' }]);
	assert.deepEqual(channelsOf({ omero: { channels: [{ label: 'GFP' }] } }), [{ label: 'GFP' }]);
	assert.deepEqual(channelsOf({}), []);
});

test('the finest and the coarsest level', () => {
	assert.deepEqual(levelsOf(MULTISCALE), { finest: '0', coarsest: '2', count: 3 });
	assert.deepEqual(levelsOf({ datasets: [{ path: 's0' }] }), { finest: 's0', coarsest: 's0', count: 1 });
});

test('the axes by their names, and the last two with no names', () => {
	assert.deepEqual(axesOf(MULTISCALE, 4), { t: -1, c: 0, z: 1, y: 2, x: 3 });
	assert.deepEqual(axesOf({ axes: ['t', 'c', 'z', 'y', 'x'] }, 5), { t: 0, c: 1, z: 2, y: 3, x: 4 });
	assert.deepEqual(axesOf({}, 3), { t: -1, c: -1, z: -1, y: 1, x: 2 });
	// Names that do not match the rank of the array are not read.
	assert.deepEqual(axesOf(MULTISCALE, 2), { t: -1, c: -1, z: -1, y: 0, x: 1 });
});

test('the plane, and the limit above which the page reads nothing', () => {
	const axes = axesOf(MULTISCALE, 4);
	assert.deepEqual(planeOf([2, 5, 512, 640], axes), { height: 512, width: 640 });
	assert.equal(tooLarge({ height: 2048, width: 2048 }), false);
	assert.equal(tooLarge({ height: 2049, width: 2048 }), true);
	assert.equal(tooLarge({ height: 4096, width: 64 }), false);
	assert.equal(LIMIT, 2048 * 2048);
	assert.equal(tooLarge({ height: 10, width: 10 }, 99), true);
});

test('one plane: the first time, the channel, the middle of z, all of y and x', () => {
	assert.deepEqual(selectionOf([2, 5, 512, 640], axesOf(MULTISCALE, 4), 1), [1, 2, null, null]);
	assert.deepEqual(selectionOf([2, 5, 512, 640], axesOf(MULTISCALE, 4), 7), [1, 2, null, null]);
	assert.deepEqual(selectionOf([3, 1, 4, 8, 8], axesOf({ axes: ['t', 'c', 'z', 'y', 'x'] }, 5)), [0, 0, 2, null, null]);
	assert.deepEqual(selectionOf([64, 64], axesOf({}, 2)), [null, null]);
});

test('the channel to show: the first one that is active', () => {
	assert.equal(channelOf([]), 0);
	assert.equal(channelOf([{ active: false }, { active: true }]), 1);
	assert.equal(channelOf([{ label: 'DAPI' }]), 0);
	assert.equal(channelOf([{ active: false }]), 0);
});

test('the range of the greys: the window of the channel, else the values', () => {
	assert.deepEqual(rangeOf([0, 1, 2], { window: { start: 100, end: 900 } }), [100, 900]);
	assert.deepEqual(rangeOf([0, 1, 2], { window: { start: 5, end: 5 } }), [0, 2]);
	const values = Array.from({ length: 1000 }, (_, at) => at);
	const [low, high] = rangeOf(values);
	assert.ok(low >= 0 && low <= 10, `low ${low}`);
	assert.ok(high >= 989 && high <= 999, `high ${high}`);
	assert.deepEqual(rangeOf([7, 7, 7]), [7, 8]);
	assert.deepEqual(rangeOf([]), [0, 1]);
	assert.deepEqual(rangeOf(new Uint16Array([0, 10, 20])), [0, 20]);
});

test('the greys of a plane, from black to white', () => {
	const pixels = greys([0, 128, 255, 300], [0, 255]);
	assert.deepEqual([...pixels], [0, 0, 0, 255, 128, 128, 128, 255, 255, 255, 255, 255, 255, 255, 255, 255]);
});

test('the objects of a label: their edge, and a faint inside', () => {
	// A square of 3 × 3 of one object in a plane of 5 × 5: its middle is inside.
	const values = new Uint32Array(25);
	for (const y of [1, 2, 3]) for (const x of [1, 2, 3]) values[y * 5 + x] = 4;
	const pixels = outlines(values, 5, 5, [10, 20, 30]);
	const alpha = (x, y) => pixels[4 * (y * 5 + x) + 3];
	assert.equal(alpha(0, 0), 0);
	assert.equal(alpha(1, 1), 255);
	assert.equal(alpha(2, 1), 255);
	assert.equal(alpha(2, 2), 70);
	assert.deepEqual([...pixels.slice(4 * 12, 4 * 12 + 3)], [10, 20, 30]);
	// Two objects side by side: each has its edge where they meet.
	const two = outlines(new Uint8Array([1, 1, 1, 2, 2, 2]), 6, 1, [0, 0, 0]);
	assert.equal(two[4 * 2 + 3], 255);
	assert.equal(two[4 * 3 + 3], 255);
});

test('a colour of the page as numbers', () => {
	assert.deepEqual(rgbOf('#d8e9ff'), [216, 233, 255]);
	assert.deepEqual(rgbOf(' #FFF '), [255, 255, 255]);
	assert.equal(rgbOf('rgb(1, 2, 3)'), null);
	assert.equal(rgbOf(''), null);
});

test('the image of a label: by the folder labels of its image', () => {
	const image = { path: 'plate.zarr/A/1/0', type: 'image' };
	assert.equal(imageOfLabel({ path: 'plate.zarr/A/1/0/labels/nuclei', type: 'label' }, image), 'plate.zarr/A/1/0');
	assert.equal(imageOfLabel({ path: 'plate.zarr/A/1/0/other/nuclei', type: 'label' }, image), null);
	assert.equal(imageOfLabel({ path: 'plate.zarr/A/1/0/labels/a/b', type: 'label' }, image), null);
	assert.equal(imageOfLabel({ path: 'plate.zarr/A/1/0/labels/nuclei', type: 'label' }, { ...image, state: 'no_data' }), null);
	assert.equal(imageOfLabel({ path: 'plate.zarr/A/1/0', type: 'image' }, null), null);
});

test('a label drawn larger, so that its edges are thin', () => {
	assert.equal(factorOf({ height: 64, width: 64 }), 6);
	assert.equal(factorOf({ height: 64, width: 150 }), 2);
	assert.equal(factorOf({ height: 2048, width: 2048 }), 1);
	const values = new Uint8Array([1, 2, 3, 4]);
	assert.equal(enlarge(values, 2, 2, 1), values);
	assert.deepEqual([...enlarge(values, 2, 2, 2)], [1, 1, 2, 2, 1, 1, 2, 2, 3, 3, 4, 4, 3, 3, 4, 4]);
	assert.ok(enlarge(values, 2, 2, 3) instanceof Uint8Array);
});
