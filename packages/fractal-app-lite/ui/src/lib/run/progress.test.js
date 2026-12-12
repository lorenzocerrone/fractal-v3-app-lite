import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stepProgress, filled } from './progress.js';

const run = {
	counts: [
		{ step: 'convert', done: 3, failed: 1, waiting: 0 },
		{ step: 'segment', done: 0, failed: 0, waiting: 4 }
	]
};

test('without the jobs, the counts of the run: the jobs that run are not known', () => {
	const found = stepProgress(run);
	assert.deepEqual(found.convert, { done: 3, failed: 1, running: 0, waiting: 0, total: 4 });
	assert.deepEqual(found.segment, { done: 0, failed: 0, running: 0, waiting: 4, total: 4 });
});

test('with the jobs, the records count what ended and what runs; the counts give what waits', () => {
	const jobs = [
		{ step: 'convert', state: 'done' },
		{ step: 'convert', state: 'done' },
		{ step: 'convert', state: 'done' },
		{ step: 'convert', state: 'done' },
		{ step: 'convert', state: 'failed' },
		{ step: 'convert', state: 'running' },
		{ step: 'convert', state: 'submitted' }
	];
	const found = stepProgress(run, jobs);
	// The records are newer than the counts of the run: four done, not three.
	assert.deepEqual(found.convert, { done: 4, failed: 1, running: 2, waiting: 0, total: 7 });
	assert.deepEqual(found.segment, { done: 0, failed: 0, running: 0, waiting: 4, total: 4 });
});

test('a job of a step that the counts do not name yet still counts', () => {
	const found = stepProgress({ counts: [] }, [{ step: 'measure', state: 'running' }]);
	assert.deepEqual(found.measure, { done: 0, failed: 0, running: 1, waiting: 0, total: 1 });
});

test('no run, no progress', () => {
	assert.deepEqual(stepProgress(null), {});
	assert.deepEqual(stepProgress(undefined, []), {});
});

test('the part that a box fills: what ended, failed jobs too', () => {
	assert.equal(filled({ done: 1, failed: 1, running: 1, waiting: 1, total: 4 }), 0.5);
	assert.equal(filled({ done: 0, failed: 0, running: 0, waiting: 0, total: 0 }), 0);
	assert.equal(filled(null), 0);
});
