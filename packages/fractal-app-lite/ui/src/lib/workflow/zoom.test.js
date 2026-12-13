// Run with `node --test` (pixi run -e app ui-unit).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ZOOM, PAD, frame, fitAll, boxOf, opening, zoomAt, zoomTo, wheel, intoView, names, along, MAP, mapOf } from './zoom.js';
import { layout } from './layout.js';

const view = { width: 600, height: 300, top: 36 };
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);
// Where a point of the graph is in the window.
const at = (place, x, y) => [place.tx + x * place.k, place.ty + y * place.k];

test('a frame puts its box in the middle of the window, under the controls, up to 100%', () => {
	const small = frame(view, [100, 50, 200, 100]);
	assert.equal(small.k, 1);
	const [x0, y0] = at(small, 100, 50);
	const [x1, y1] = at(small, 200, 100);
	close((x0 + x1) / 2, view.width / 2);
	close((y0 + y1) / 2, view.top + (view.height - view.top) / 2);
	// A box larger than the window: as large as it fits, inside the room.
	const large = frame(view, [0, 0, 1136, 100]);
	close(large.k, (view.width - 2 * PAD) / 1136);
	const [left] = at(large, 0, 0);
	const [right] = at(large, 1136, 0);
	close(left, PAD);
	close(right, view.width - PAD);
	// A fit shows any graph whole, under the range of the zoom if it must: a graph
	// ten times the window.
	const huge = { width: 10 * view.width, height: 10 * view.height };
	const all = fitAll(view, huge);
	assert.ok(all.k < ZOOM.min);
	const [a0, b0] = at(all, 0, 0);
	const [a1, b1] = at(all, huge.width, huge.height);
	assert.ok(a0 >= PAD - 1e-9 && a1 <= view.width - PAD + 1e-9);
	assert.ok(b0 >= view.top + PAD - 1e-9 && b1 <= view.height - PAD + 1e-9);
	// From there, a zoom out of the person stays, and a zoom in goes up.
	assert.equal(zoomAt(all, 0.8, 0, 0).k, all.k);
	assert.ok(zoomAt(all, 1.25, 0, 0).k > all.k);
});

test('the window opens fitted while the names read, else at 100% on what runs again', () => {
	// The demo at a laptop: 718 px wide in a window of 600, at 0.79.
	const demo = { width: 718, height: 148 };
	assert.ok(opening(view, demo, [0, 0, 118, 64]).k >= ZOOM.read);
	assert.deepEqual(opening(view, demo, [0, 0, 118, 64]), fitAll(view, demo));
	// A wide graph: under 70% fitted, so it opens at 100% on the steps that run again.
	const wide = { width: 3000, height: 400 };
	const again = [2000, 100, 2236, 164];
	const opened = opening(view, wide, again);
	assert.equal(opened.k, 1);
	const [x0] = at(opened, 2000, 0);
	const [x1] = at(opened, 2236, 0);
	close((x0 + x1) / 2, view.width / 2);
	// With nothing to run again: fitted, however small.
	assert.deepEqual(opening(view, wide, null), fitAll(view, wide));
	assert.ok(opening(view, wide, null).k < ZOOM.read);
});

test('the box of some nodes, or none', () => {
	const nodes = [
		{ id: 'a', x: 10, y: 20 },
		{ id: 'b', x: 200, y: 5 },
		{ id: 'c', x: 400, y: 300 }
	];
	assert.deepEqual(boxOf(nodes, new Set(['a', 'b']), { width: 118, height: 64 }), [10, 5, 318, 84]);
	assert.equal(boxOf(nodes, new Set(), { width: 118, height: 64 }), null);
});

test('a zoom keeps the point under the pointer, inside its range', () => {
	const place = { k: 0.8, tx: 40, ty: -12 };
	const graph = [(250 - place.tx) / place.k, (90 - place.ty) / place.k];
	const zoomed = zoomAt(place, 1.25, 250, 90);
	close(zoomed.k, 1);
	const [x, y] = at(zoomed, ...graph);
	close(x, 250);
	close(y, 90);
	assert.equal(zoomAt(place, 100, 0, 0).k, ZOOM.max);
	assert.equal(zoomAt(place, 0.001, 0, 0).k, ZOOM.min);
	// 100% around the middle of the window.
	const full = zoomTo(place, 1, view);
	assert.equal(full.k, 1);
	const middle = [(300 - place.tx) / place.k, (150 - place.ty) / place.k];
	close(at(full, ...middle)[0], 300);
	close(at(full, ...middle)[1], 150);
});

test('a mouse wheel and a pinch zoom at the pointer; two fingers move the graph', () => {
	const place = { k: 1, tx: 0, ty: 0 };
	// A mouse wheel: lines, or a large step with no sideways delta.
	const mouse = wheel(place, { deltaX: 0, deltaY: 100, deltaMode: 0 }, 50, 50);
	assert.ok(mouse.k < 1);
	assert.ok(wheel(place, { deltaX: 0, deltaY: -3, deltaMode: 1 }, 50, 50).k > 1);
	// A pinch: small steps with the ctrl key.
	const pinch = wheel(place, { deltaX: 0, deltaY: -4, deltaMode: 0, ctrlKey: true }, 50, 50);
	assert.ok(pinch.k > 1);
	close(at(pinch, 50, 50)[0], 50);
	// Two fingers: small steps, often sideways too, move the graph and keep the zoom.
	assert.deepEqual(wheel(place, { deltaX: 6, deltaY: -10, deltaMode: 0 }, 50, 50), { k: 1, tx: -6, ty: 10 });
	assert.deepEqual(wheel(place, { deltaX: 0, deltaY: 12, deltaMode: 0 }, 50, 50), { k: 1, tx: 0, ty: -12 });
});

test('the step in focus is brought into the window, with the least move', () => {
	const place = { k: 1, tx: 0, ty: 0 };
	// In view: nothing moves.
	assert.deepEqual(intoView(place, view, [100, 100, 218, 164]), place);
	// Past the right: it comes to the right edge, less the room.
	const right = intoView(place, view, [700, 100, 818, 164]);
	assert.equal(right.tx, view.width - PAD - 818);
	assert.equal(right.ty, 0);
	// Above the top: under the controls.
	const up = intoView({ k: 0.5, tx: 0, ty: 0 }, view, [0, -100, 118, -36]);
	assert.equal(up.ty, view.top + PAD + 50);
	// Larger than the window: its start.
	assert.equal(intoView(place, view, [700, 100, 2000, 164]).tx, PAD - 700);
});

test('the names: never under 11 px, and under 70% only for some', () => {
	assert.deepEqual(names(1), { all: true, lift: 1 });
	assert.equal(names(2).lift, 1);
	const at70 = names(0.7);
	assert.equal(at70.all, true);
	close(12 * at70.lift * 0.7, 11);
	assert.equal(names(0.69).all, false);
	close(12 * names(0.4).lift * 0.4, 11);
});

test('the arrows go along the edges, and across a rank to its neighbour', () => {
	// scan → convert → segment, measure; convert → measure; segment → measure.
	const nodes = ['scan', 'convert', 'segment', 'measure', 'table'].map((id) => ({ id }));
	const edges = [
		['scan', 'convert'],
		['convert', 'segment'],
		['convert', 'table'],
		['segment', 'measure'],
		['convert', 'measure']
	].map(([from, to]) => ({ from, to }));
	for (const direction of ['right', 'down']) {
		const drawn = layout(nodes, edges, { width: 118, height: 64, row: 98, channel: 28, direction });
		const [next, back, after, before] =
			direction === 'right' ? ['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp'] : ['ArrowDown', 'ArrowUp', 'ArrowRight', 'ArrowLeft'];
		assert.equal(along(drawn, 'scan', next, direction), 'convert');
		assert.equal(along(drawn, 'convert', back, direction), 'scan');
		assert.equal(along(drawn, 'scan', back, direction), null);
		assert.equal(along(drawn, 'measure', next, direction), null);
		assert.ok(['segment', 'table', 'measure'].includes(along(drawn, 'convert', next, direction)));
		assert.equal(along(drawn, 'measure', back, direction) !== null, true);
		// segment and table are in one rank: across goes from one to the other.
		const one = along(drawn, 'segment', after, direction) ?? along(drawn, 'segment', before, direction);
		assert.equal(one, 'table');
		assert.equal(along(drawn, 'scan', after, direction), null);
		assert.equal(along(drawn, 'scan', 'Enter', direction), null);
	}
});

test('the small map: the whole graph in its box, and the window on it', () => {
	// A wide graph: the width of the map holds it.
	const wide = mapOf({ width: 718, height: 148 }, { k: 1, tx: 0, ty: 0 }, view);
	close(wide.width, MAP.width);
	assert.ok(wide.height <= MAP.height);
	close(wide.window.w, view.width * wide.scale);
	// A tall one: its height.
	const tall = mapOf({ width: 200, height: 1000 }, { k: 1, tx: 0, ty: 0 }, view);
	close(tall.height, MAP.height);
	// The graph fitted: the window holds the whole map.
	const graph = { width: 718, height: 148 };
	const place = fitAll(view, graph);
	const fitted = mapOf(graph, place, view);
	assert.ok(fitted.window.x <= 0 && fitted.window.y <= 0);
	assert.ok(fitted.window.x + fitted.window.w >= fitted.width - 1e-9);
	assert.ok(fitted.window.y + fitted.window.h >= fitted.height - 1e-9);
	assert.equal(fitted.whole, true);
	// Zoomed in at 2 and moved: the window is a part of the map, where the graph is.
	const part = mapOf(graph, { k: 2, tx: -400, ty: -100 }, view);
	close(part.window.x, 200 * part.scale);
	close(part.window.y, 50 * part.scale);
	close(part.window.w, 300 * part.scale);
	assert.equal(part.whole, false);
});
