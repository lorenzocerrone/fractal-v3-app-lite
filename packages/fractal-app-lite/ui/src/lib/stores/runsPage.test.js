// Run with `node --test` (pixi run -e app ui-unit).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PAGE, wanted, newestQuery, olderQuery, putNewest, putOlder } from './runsPage.js';

// The runs of a server with `total` runs, the newest first, as a request gives them.
const server = (total) => ({
	newest: (limit) => Array.from({ length: Math.min(limit, total) }, (_, at) => ({ run: `r${total - at}`, number: total - at, state: 'complete' })),
	older: (limit, before) =>
		Array.from({ length: Math.min(limit, before - 1) }, (_, at) => ({ run: `r${before - 1 - at}`, number: before - 1 - at, state: 'complete' }))
});
const numbers = (runs) => runs.map((one) => one.number);

test('the page asks for one run more than it shows', () => {
	assert.equal(wanted(0), PAGE);
	assert.equal(wanted(60), 60);
	assert.equal(wanted(5000), 999);
	assert.equal(newestQuery(50), '?limit=51');
	assert.equal(olderQuery(11), '?limit=51&before=11');
});

test('the first page says whether older runs exist', () => {
	const few = putNewest([], false, server(7).newest(51), 50);
	assert.equal(few.runs.length, 7);
	assert.equal(few.more, false);
	// Exactly one page: no older run.
	const exact = putNewest([], false, server(50).newest(51), 50);
	assert.deepEqual([exact.runs.length, exact.more], [50, false]);
	const many = putNewest([], false, server(60).newest(51), 50);
	assert.deepEqual([many.runs.length, many.more], [50, true]);
	assert.equal(many.runs[0].number, 60);
	assert.equal(many.runs.at(-1).number, 11);
});

test('the next page, and then a new read of all of them: no older run comes back', () => {
	const from = server(60);
	const first = putNewest([], false, from.newest(51), 50);
	const all = putOlder(first.runs, from.older(51, 11));
	assert.deepEqual([all.runs.length, all.more], [60, false]);
	assert.deepEqual(numbers(all.runs).slice(48, 52), [12, 11, 10, 9]);
	// A read of the newest 60 gives 60 runs: the page holds every run, as before.
	const again = putNewest(all.runs, all.more, from.newest(61), 60);
	assert.deepEqual([again.runs.length, again.more], [60, false]);
	// With 120 runs the second page is full, and a third exists.
	const big = server(120);
	const two = putOlder(putNewest([], false, big.newest(51), 50).runs, big.older(51, 71));
	assert.deepEqual([two.runs.length, two.more], [100, true]);
	const exact = server(100);
	const both = putOlder(putNewest([], false, exact.newest(51), 50).runs, exact.older(51, 51));
	assert.deepEqual([both.runs.length, both.more], [100, false]);
});

test('an answer that was asked before the page loaded more keeps the older runs', () => {
	const from = server(60);
	const first = putNewest([], false, from.newest(51), 50);
	const all = putOlder(first.runs, from.older(51, 11));
	// The request for the newest 50 was on its way, with a run that changed and a new run.
	const late = server(61).newest(51);
	late[1] = { ...late[1], state: 'stopped' };
	const found = putNewest(all.runs, all.more, late, 50);
	assert.equal(found.runs.length, 61);
	assert.deepEqual(numbers(found.runs).slice(0, 3), [61, 60, 59]);
	assert.equal(found.runs[1].state, 'stopped');
	assert.equal(found.runs.at(-1).number, 1);
	assert.equal(found.more, false);
});

test('a run that the page holds twice is one run', () => {
	const held = server(3).newest(3);
	const found = putOlder(held, [{ run: 'r1', number: 1 }, { run: 'r0', number: 0 }]);
	assert.deepEqual(numbers(found.runs), [3, 2, 1, 0]);
});
