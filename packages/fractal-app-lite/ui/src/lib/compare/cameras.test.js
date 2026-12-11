// Run with `node --test` (pixi run -e app ui-unit).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sameCamera, together } from './cameras.js';

const at = (x, y, zoom = 0) => ({ target: [x, y], zoom });

/**
 * Two viewers as vizarr is one: each holds its camera, takes one from the page, and
 * tells it back only when `answer` is called, as a viewer does a moment later.
 */
function pair() {
	const cameras = together();
	const viewer = (side) => {
		const one = { side, camera: null, taken: [], late: [] };
		one.leave = cameras.join(side, (camera) => {
			one.camera = camera;
			one.taken.push(camera);
			one.late.push(camera);
		});
		/** The person moves this viewer. */
		one.drag = (camera) => {
			cameras.lead(side);
			one.move(camera);
		};
		/** The viewer comes to a camera by itself, and tells it. */
		one.move = (camera) => {
			one.camera = camera;
			cameras.moved(side, camera);
		};
		/** The viewer tells back the oldest camera that it took, or all of them. */
		one.answer = (all = false) => {
			for (const camera of one.late.splice(0, all ? one.late.length : 1)) cameras.moved(side, camera);
		};
		return one;
	};
	return { cameras, a: viewer('a'), b: viewer('b') };
}

test('two cameras are the same by their numbers', () => {
	assert.equal(sameCamera(at(1, 2, 3), at(1, 2, 3)), true);
	assert.equal(sameCamera(at(1, 2, 3), at(1, 2, 3.1)), false);
	assert.equal(sameCamera(at(1, 2, 3), at(1.5, 2, 3)), false);
	assert.equal(sameCamera(at(1, 2, 3), null), false);
	assert.equal(sameCamera(null, null), false);
});

test('the first camera that a viewer tells is the camera of all', () => {
	const { cameras, a, b } = pair();
	assert.equal(cameras.camera(), null);
	a.move(at(40, 40, 2));
	assert.deepEqual(cameras.camera(), at(40, 40, 2));
	assert.deepEqual(b.taken, [at(40, 40, 2)]);
	assert.deepEqual(a.taken, []); // the one that told it is given nothing
	// The other tells it back: nothing more moves.
	b.answer();
	assert.deepEqual(a.taken, []);
	assert.deepEqual(b.taken, [at(40, 40, 2)]);
});

test('the viewer that the person moves leads, and the other follows', () => {
	const { cameras, a, b } = pair();
	a.move(at(40, 40, 2));
	b.answer();
	a.drag(at(50, 40, 2));
	assert.deepEqual(b.camera, at(50, 40, 2));
	b.answer();
	// The person goes to the other viewer: it leads now.
	b.drag(at(50, 60, 3));
	assert.equal(cameras.leader(), 'b');
	assert.deepEqual(a.camera, at(50, 60, 3));
	assert.deepEqual(cameras.camera(), at(50, 60, 3));
	a.answer();
	assert.deepEqual(b.camera, at(50, 60, 3));
	assert.equal(b.taken.length, 2); // the first camera and the first drag of A, and no more
});

test('a late answer of the one that follows does not move the leader back', () => {
	const { cameras, a, b } = pair();
	a.move(at(0, 0));
	b.answer();
	// A fast drag: three cameras before the other viewer tells the first one back.
	a.drag(at(1, 0));
	a.drag(at(2, 0));
	a.drag(at(3, 0));
	assert.equal(b.taken.length, 4);
	b.answer(); // the camera 1, when the leader is at 3
	assert.deepEqual(a.taken, []); // the leader was given nothing
	assert.deepEqual(a.camera, at(3, 0));
	assert.equal(b.taken.length, 4); // and the follower is not given the last one again
	b.answer(true);
	assert.deepEqual(a.taken, []);
	assert.deepEqual(cameras.camera(), at(3, 0));
	assert.deepEqual(b.camera, at(3, 0));
});

test('a viewer that tells only the last of the cameras that it took', () => {
	const { cameras, a, b } = pair();
	a.move(at(0, 0));
	a.drag(at(1, 0));
	a.drag(at(2, 0));
	// React draws one time for the three: the viewer tells the last one, and is quiet.
	b.late.splice(0, 2);
	b.answer();
	assert.equal(b.taken.length, 3);
	assert.deepEqual(a.taken, []);
	// Its next camera is its own: it does not lead, so it takes the camera of all again.
	b.move(at(9, 9));
	assert.deepEqual(b.camera, at(2, 0));
	assert.deepEqual(cameras.camera(), at(2, 0));
});

test('a viewer that does not lead and picks a camera of its own takes the camera of all again', () => {
	const { cameras, a, b } = pair();
	a.move(at(40, 40, 2)); // the image of A is there first
	b.answer();
	a.drag(at(10, 10, 4));
	b.answer();
	// The image of B is there late, and B fits it: the person did not act in B.
	b.move(at(40, 40, 2));
	assert.deepEqual(b.camera, at(10, 10, 4));
	assert.deepEqual(a.taken, []);
	assert.deepEqual(cameras.camera(), at(10, 10, 4));
	// Before any person acted, the same: the first camera stays the camera of all.
	const fresh = pair();
	fresh.a.move(at(1, 1));
	fresh.b.move(at(2, 2));
	assert.deepEqual(fresh.b.camera, at(1, 1));
	assert.deepEqual(fresh.a.taken, []);
});

test('a viewer that tells the camera of all again moves no one, and is given nothing', () => {
	const { a, b } = pair();
	a.drag(at(5, 5, 1));
	a.drag(at(5, 5, 1));
	assert.equal(b.taken.length, 1);
	// The one that follows tells it a second time, as a viewer does when its size changes.
	b.answer();
	b.move(at(5, 5, 1));
	assert.equal(b.taken.length, 1);
	assert.deepEqual(a.taken, []);
});

test('a viewer that comes later is given the camera of all, and one that is gone is given nothing', () => {
	const cameras = together();
	cameras.moved('a', at(7, 8, 1));
	const taken = [];
	const leave = cameras.join('b', (camera) => taken.push(camera));
	assert.deepEqual(taken, [at(7, 8, 1)]);
	cameras.lead('a');
	cameras.moved('a', at(9, 8, 1));
	assert.equal(taken.length, 2);
	leave();
	cameras.moved('a', at(10, 8, 1));
	assert.equal(taken.length, 2);
	// A viewer that came in its place is not taken away by the old function.
	const again = [];
	cameras.join('b', (camera) => again.push(camera));
	leave();
	cameras.moved('a', at(11, 8, 1));
	assert.deepEqual(again, [at(10, 8, 1), at(11, 8, 1)]);
});

test('each camera that the page gives is a new object', () => {
	const { a, b } = pair();
	const told = at(3, 4, 5);
	a.move(told);
	a.drag(at(3, 4, 6));
	a.drag(at(3, 4, 5));
	assert.notEqual(b.taken[0], told);
	assert.notEqual(b.taken[0], b.taken[2]);
	assert.notEqual(b.taken[0].target, told.target);
	assert.deepEqual(b.taken[0], b.taken[2]);
});

test('a viewer that loads again comes back to the camera of all, even the one that led', () => {
	const { cameras, a, b } = pair();
	a.move(at(40, 40, 2));
	a.drag(at(10, 10, 4));
	b.answer(true);
	// The two viewers load again: each is gone, comes again, and fits its image.
	a.leave();
	b.leave();
	const taken = { a: [], b: [] };
	for (const side of ['a', 'b']) cameras.join(side, (camera) => taken[side].push(camera));
	assert.equal(cameras.leader(), null);
	cameras.moved('a', at(40, 40, 2));
	cameras.moved('b', at(40, 40, 2));
	assert.deepEqual(cameras.camera(), at(10, 10, 4));
	assert.deepEqual(taken.a, [at(10, 10, 4), at(10, 10, 4)]);
	assert.deepEqual(taken.b, [at(10, 10, 4), at(10, 10, 4)]);
});

/** The two viewers of `pair` load again: each is gone, comes again, and is given the camera of all. */
function loadAgain({ cameras, a, b }) {
	for (const one of [a, b]) {
		one.leave();
		one.late.length = 0;
		one.leave = cameras.join(one.side, (camera) => {
			one.camera = camera;
			one.taken.push(camera);
			one.late.push(camera);
		});
	}
}

test('a camera given two times and told back one time hides no later move to it', () => {
	const both = pair();
	const { cameras, a, b } = both;
	a.move(at(40, 40, 2));
	a.drag(at(10, 10, 4));
	b.answer(true);
	loadAgain(both);
	// Each viewer fits its image, is given the camera of all a second time, and tells
	// it back one time: it took the first one before its image was there.
	for (const one of [a, b]) {
		one.move(at(40, 40, 2));
		one.late.shift();
		one.answer(true);
	}
	assert.deepEqual(a.camera, at(10, 10, 4));
	assert.deepEqual(b.camera, at(10, 10, 4));
	// Zoom in, and zoom out to the very camera of before: the other one follows both.
	a.drag(at(10, 10, 4.5));
	a.drag(at(10, 10, 4));
	assert.deepEqual(cameras.camera(), at(10, 10, 4));
	assert.deepEqual(b.camera, at(10, 10, 4));
});

test('a viewer that tells back no camera hides no move of the person', () => {
	const { cameras, a, b } = pair();
	a.move(at(40, 40, 2));
	b.move(at(40, 40, 2));
	// B follows A, and tells nothing back: the page waits for each camera.
	a.drag(at(41, 40, 2));
	a.drag(at(42, 40, 2));
	a.drag(at(43, 40, 2));
	// The person moves B, and then goes back to a place that B was given before.
	b.drag(at(50, 40, 2));
	b.drag(at(42, 40, 2));
	assert.deepEqual(cameras.camera(), at(42, 40, 2));
	assert.deepEqual(a.camera, at(42, 40, 2));
});

test('a late answer of the viewer that leads now is still no move', () => {
	const { cameras, a, b } = pair();
	a.move(at(40, 40, 2));
	a.drag(at(41, 40, 2));
	// The person acts in B before B told back the camera of A: the answer comes then.
	cameras.lead('b');
	b.answer(true);
	assert.deepEqual(a.taken, []);
	assert.deepEqual(cameras.camera(), at(41, 40, 2));
});

test('a viewer that the person presses while it loads again does not lead with its fit', () => {
	const both = pair();
	const { cameras, a, b } = both;
	a.move(at(40, 40, 2));
	a.drag(at(10, 10, 4));
	b.answer(true);
	loadAgain(both);
	// The person presses in A before its image is there; A then fits its image.
	cameras.lead('a');
	a.move(at(40, 40, 2));
	b.move(at(40, 40, 2));
	assert.deepEqual(cameras.camera(), at(10, 10, 4));
	assert.deepEqual(a.camera, at(10, 10, 4));
	assert.deepEqual(b.camera, at(10, 10, 4));
	// The fit was the first camera of A. Its next one is a move of the person: A leads.
	a.answer(true);
	a.move(at(12, 10, 4));
	assert.deepEqual(cameras.camera(), at(12, 10, 4));
	assert.deepEqual(b.camera, at(12, 10, 4));
});
