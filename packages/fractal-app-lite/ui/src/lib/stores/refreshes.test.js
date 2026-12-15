// Run with `node --test` (pixi run -e app ui-unit).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SOON, DURING_RUN, refreshAt, readsPreview } from './refreshes.js';

// The page of `live.js`, with a clock: a message that asks for a read again at each
// time of `times`, `busy` at each of them, and the reads that the page makes, each
// one `takes` ms. The answer: the times of the reads, and whether each read the preview.
function simulate(times, { busy, centre = 'run', takes = 50 }) {
	const reads = [];
	let pending = null;
	let last = -Infinity;
	let running = null; // the end of the read on its way
	const fire = (until) => {
		while (pending !== null && pending <= until) {
			const at = pending;
			pending = null;
			reads.push({ at, preview: readsPreview({ busy: busy(at), centre }) });
			running = at + takes;
		}
		if (running !== null && running <= until) {
			last = running;
			running = null;
		}
	};
	for (const now of times) {
		fire(now);
		pending = refreshAt({ now, busy: busy(now), pending, last: running !== null ? now : last });
	}
	fire(Infinity);
	return reads;
}

test('outside a run, a burst of messages is one read again, SOON after the last', () => {
	assert.equal(refreshAt({ now: 1000, busy: null }), 1000 + SOON);
	assert.equal(refreshAt({ now: 1000, busy: null, pending: 1100 }), 1000 + SOON);
	const reads = simulate([0, 50, 100], { busy: () => null });
	assert.deepEqual(reads, [{ at: 100 + SOON, preview: true }]);
});

test('during a run, the read that waits stays, and the next one waits for DURING_RUN', () => {
	assert.equal(refreshAt({ now: 1000, busy: 'a run', pending: 1150 }), 1150);
	assert.equal(refreshAt({ now: 1000, busy: 'a run' }), 1000 + SOON);
	assert.equal(refreshAt({ now: 1000, busy: 'a run', last: 500 }), 500 + DURING_RUN);
	// A read on its way counts as one that just ended.
	assert.equal(refreshAt({ now: 1000, busy: 'a run', last: 1000 }), 1000 + DURING_RUN);
});

test('the jobs of a run no longer each read the preview when the centre does not show the plan', () => {
	// A run of 20 s, with a message for each applied job every 200 ms, as the server
	// sends them; then the message that the run ended.
	const end = 20_000;
	const times = Array.from({ length: end / 200 }, (_, at) => at * 200);
	const busy = (at) => (at < end ? 'a run' : null);
	const reads = simulate([...times, end], { busy });
	// Before this step: a read again, with its preview, for each of the 100 messages.
	assert.ok(reads.length <= end / DURING_RUN + 2, `${reads.length} reads`);
	assert.deepEqual(
		reads.filter((one) => one.preview).map((one) => one.at),
		[end + SOON]
	);
	// The reads of the run are DURING_RUN apart, and the last one comes after the last
	// message: nothing of the run is left unread.
	for (let at = 1; at < reads.length - 1; at++) assert.ok(reads[at].at - reads[at - 1].at >= DURING_RUN);
	assert.ok(reads.at(-1).at > end);
});

test('a run whose last message says nothing of its end: the last read comes anyway', () => {
	const times = Array.from({ length: 20 }, (_, at) => at * 200);
	const reads = simulate(times, { busy: () => 'a run' });
	assert.ok(reads.at(-1).at > times.at(-1));
});

test('with the plan in the centre, the reads of a run read the preview, as few', () => {
	const end = 10_000;
	const times = Array.from({ length: end / 200 }, (_, at) => at * 200);
	const reads = simulate([...times, end], { busy: (at) => (at < end ? 'a run' : null), centre: 'workflow' });
	assert.ok(reads.length <= end / DURING_RUN + 2, `${reads.length} reads`);
	assert.ok(reads.every((one) => one.preview));
});

test('the preview is read outside a run, or with the plan in the centre', () => {
	assert.equal(readsPreview({ busy: null, centre: 'step' }), true);
	assert.equal(readsPreview({ busy: 'a run', centre: 'workflow' }), true);
	for (const centre of ['step', 'run', 'node', 'history', 'changes', 'comparison']) {
		assert.equal(readsPreview({ busy: 'a run', centre }), false, centre);
	}
	// The page entered the dataset during a run: it reads the first preview.
	assert.equal(readsPreview({ busy: 'a run', centre: 'step', held: false }), true);
});
