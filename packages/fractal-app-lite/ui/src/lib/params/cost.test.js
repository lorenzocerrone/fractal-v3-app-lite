// Run with `node --test` (pixi run -e app ui-unit).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextRun, costLine } from './cost.js';

const STEPS = [
	{ id: 'convert', name: 'Convert' },
	{ id: 'segment', name: 'Segment nuclei' },
	{ id: 'measure', name: 'Measure' },
	{ id: 'table', name: 'Well table' }
];

test('the jobs that start now, then the ones that wait, and the steps kept', () => {
	const cost = nextRun(STEPS, [
		{ step: 'convert', jobs: 0, waiting: 0, exist: 4 },
		{ step: 'segment', jobs: 8, waiting: 0, exist: 0 },
		{ step: 'measure', jobs: 0, waiting: 8, exist: 0 },
		{ step: 'table', jobs: 0, waiting: 4, exist: 0 }
	]);
	assert.equal(cost.jobs, 20);
	assert.equal(costLine(cost), 'Next run: 8 Segment nuclei, then 8 Measure and 4 Well table; Convert is kept');
});

test('nothing to run, and blocked jobs', () => {
	const cost = nextRun(STEPS, [
		{ step: 'convert', exist: 4 },
		{ step: 'segment', exist: 8 },
		{ step: 'measure', blocked: 8 }
	]);
	assert.equal(cost.jobs, 0);
	assert.equal(costLine(cost), 'Next run: nothing to run; Convert and Segment nuclei are kept · 8 blocked');
});

test('no preview, no line', () => {
	assert.equal(nextRun(STEPS, null), null);
	assert.equal(costLine(null), '');
});

test('a step with jobs now and jobs that wait counts both', () => {
	const cost = nextRun([{ id: 'a' }], [{ step: 'a', jobs: 2, waiting: 3 }]);
	assert.equal(costLine(cost), 'Next run: 5 a');
});
