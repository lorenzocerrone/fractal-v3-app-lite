import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stepTimes, timeOf, planCounts, duration, roughly } from './times.js';

const job = (step, start, end, state = 'done') => ({
	step,
	state,
	started: start === null ? null : new Date(Date.UTC(2026, 11, 13, 10, 0, start)).toISOString(),
	ended: end === null ? null : new Date(Date.UTC(2026, 11, 13, 10, 0, end)).toISOString()
});

test('a step takes the span of its jobs over their count: jobs in parallel take less than their sum', () => {
	const times = stepTimes([
		job('convert', 0, 10),
		job('convert', 0, 10),
		job('convert', 10, 20),
		job('convert', 10, 20),
		job('segment', 20, 26)
	]);
	assert.deepEqual(times, { convert: 5, segment: 6 });
});

test('a job that did not start or did not end has no time, and a failed job has its time', () => {
	const times = stepTimes([
		job('convert', 0, null, 'running'),
		job('convert', null, null, 'submitted'),
		job('segment', 0, 4, 'failed'),
		job('segment', 0, 4)
	]);
	assert.deepEqual(times, { segment: 2 });
	assert.deepEqual(stepTimes([]), {});
	assert.deepEqual(stepTimes(null), {});
});

test('a count of jobs takes the time of one job of each step, by step', () => {
	const times = { convert: 5, segment: 6 };
	assert.equal(timeOf({ convert: 4, segment: 2 }, times), 32);
	// A step with no job counts for nothing, even with no time.
	assert.equal(timeOf({ convert: 4, measure: 0 }, times), 20);
});

test('nothing when a step with jobs has no time in the last run, or when there is no job', () => {
	assert.equal(timeOf({ convert: 4, measure: 1 }, { convert: 5 }), null);
	assert.equal(timeOf({ convert: 4 }, {}), null);
	assert.equal(timeOf({ convert: 4 }, null), null);
	assert.equal(timeOf({}, { convert: 5 }), null);
	assert.equal(timeOf({ convert: 0 }, { convert: 5 }), null);
});

test('the counts of a preview: the jobs that start now and the ones that wait, by step', () => {
	const answer = {
		preview: {
			steps: [
				{ step: 'convert', jobs: 3, waiting: 0, exist: 1 },
				{ step: 'segment', jobs: 0, waiting: 3 },
				{ step: 'measure', exist: 4 }
			]
		}
	};
	assert.deepEqual(planCounts(answer), { convert: 3, segment: 3, measure: 0 });
	assert.deepEqual(planCounts(null), {});
});

test('a time in words, to ten seconds', () => {
	assert.equal(duration(null), '');
	assert.equal(duration(0.2), '1 s');
	assert.equal(duration(30), '30 s');
	assert.equal(duration(59.7), '1 min');
	assert.equal(duration(170), '2 min 50');
	assert.equal(duration(176), '3 min');
	assert.equal(duration(600), '10 min');
	assert.equal(duration(3599), '1 h');
	assert.equal(duration(3900), '1 h 5 min');
});

test('a time in words, to the minute', () => {
	assert.equal(roughly(undefined), '');
	assert.equal(roughly(40), '40 s');
	assert.equal(roughly(360), '6 min');
	assert.equal(roughly(380), '6 min');
	assert.equal(roughly(3580), '1 h');
	assert.equal(roughly(7260), '2 h 1 min');
});
