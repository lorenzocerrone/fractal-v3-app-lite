// Run with `node --test` (pixi run -e app ui-unit).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cameraOn, cameraText, outline, regionAt } from './geometry.js';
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
