// Run with `node --test` (pixi run -e app ui-unit).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cameraOn, cameraOnAll, cameraText, outline, regionAt } from './geometry.js';
import { numbers, onScreen } from './window.js';

const region = (name, x, y, lenX, lenY) => ({ name, x, y, lenX, lenY, z: 0, lenZ: 1 });

test('the outline of a region', () => {
	assert.deepEqual(outline(region('a', 10, 20, 30, 40)), [
		[10, 20],
		[40, 20],
		[40, 60],
		[10, 60]
	]);
});

test('the region under a point: the smallest one that holds it', () => {
	const big = region('big', 0, 0, 100, 100);
	const small = region('small', 10, 10, 5, 5);
	assert.equal(regionAt([50, 50], [big, small])?.name, 'big');
	assert.equal(regionAt([12, 12], [small, big])?.name, 'small');
	assert.equal(regionAt([100, 100], [big])?.name, 'big'); // the edge is inside
	assert.equal(regionAt([150, 50], [big, small]), null);
	assert.equal(regionAt([1, 1], []), null);
});

test('the camera on a region puts its middle at the middle of the viewer', () => {
	const size = { width: 600, height: 400 };
	const one = region('a', 10, 20, 40, 20);
	const camera = cameraOn(one, size);
	assert.deepEqual(camera.target, [30, 30]);
	// The region, 1.5 times smaller than the viewer on its tighter side.
	const [left] = onScreen([one.x, one.y], camera, size);
	const [right] = onScreen([one.x + one.lenX, one.y], camera, size);
	assert.equal(Math.round(right - left), 400);
	assert.deepEqual(onScreen(camera.target, camera, size), [300, 200]);
});

test('the camera in the address', () => {
	const text = cameraText({ target: [12.3456, -7.5], zoom: 1.23456 });
	assert.equal(text, '12.35,-7.50,1.235');
	assert.deepEqual(numbers(text, 3), [12.35, -7.5, 1.235]);
});

test('the camera on the whole image: in the middle, with room around it', () => {
	const bounds = { xMin: 0, yMin: 0, xMax: 83.2, yMax: 41.6, spatialUnit: 'micrometer' };
	const size = { width: 700, height: 500 };
	const camera = cameraOnAll(bounds, size, 50);
	assert.deepEqual(camera.target, [41.6, 20.8]);
	// The image is as wide as the viewer less the room, and its height fits.
	const [left, top] = onScreen([0, 0], camera, size);
	const [right, bottom] = onScreen([83.2, 41.6], camera, size);
	assert.deepEqual([left, right].map(Math.round), [50, 650]);
	assert.ok(top >= 50 && bottom <= 450);
	// A high image fits by its height.
	const high = cameraOnAll({ xMin: 10, yMin: 0, xMax: 20, yMax: 100 }, size, 50);
	assert.deepEqual(high.target, [15, 50]);
	assert.deepEqual([onScreen([15, 0], high, size)[1], onScreen([15, 100], high, size)[1]].map(Math.round), [50, 450]);
	// A viewer smaller than the room still has a camera; no size has none.
	assert.ok(Number.isFinite(cameraOnAll(bounds, { width: 40, height: 40 }, 50).zoom));
	assert.equal(cameraOnAll(bounds, { width: 0, height: 500 }), null);
	assert.equal(cameraOnAll({ xMin: 0, yMin: 0, xMax: 0, yMax: 10 }, size), null);
});
