// Run with `node --test` (pixi run -e app ui-unit).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextRun, costLine } from './cost.js';

// An answer of the preview with these steps, and what else it holds.
const answer = (steps, more = {}) => ({ check: [], gone: [], preview: { steps }, ...more });

const STEPS = [
	{ id: 'convert', name: 'Convert' },
	{ id: 'segment', name: 'Segment nuclei' },
	{ id: 'measure', name: 'Measure' },
	{ id: 'table', name: 'Well table' }
];

test('the jobs that start now, then the ones that wait, and the steps kept', () => {
	const cost = nextRun(STEPS, answer([
		{ step: 'convert', jobs: 0, waiting: 0, exist: 4 },
		{ step: 'segment', jobs: 8, waiting: 0, exist: 0 },
		{ step: 'measure', jobs: 0, waiting: 8, exist: 0 },
		{ step: 'table', jobs: 0, waiting: 4, exist: 0 }
	]));
	assert.equal(cost.jobs, 20);
	assert.equal(costLine(cost), 'Next run: 8 Segment nuclei, then 8 Measure and 4 Well table; Convert is kept');
});

test('nothing to run, and blocked jobs', () => {
	const cost = nextRun(STEPS, answer([
		{ step: 'convert', exist: 4 },
		{ step: 'segment', exist: 8 },
		{ step: 'measure', blocked: 8 }
	]));
	assert.equal(cost.jobs, 0);
	assert.equal(costLine(cost), 'Next run: nothing to run; Convert and Segment nuclei are kept · 8 blocked');
});

test('no preview, no line', () => {
	assert.equal(nextRun(STEPS, null), null);
	assert.equal(nextRun(STEPS, { check: [] }), null);
	assert.equal(costLine(null), '');
});

test('a step with jobs now and jobs that wait counts both', () => {
	const cost = nextRun([{ id: 'a' }], answer([{ step: 'a', jobs: 2, waiting: 3 }]));
	assert.equal(costLine(cost), 'Next run: 5 a');
});

test('a run that the server refuses: no counts, as the Run button says it', () => {
	const steps = [{ step: 'segment', jobs: 1, waiting: 0 }];
	const refused = nextRun(STEPS, answer(steps, { check: ['segment: threshold: less than 1'] }));
	assert.equal(refused.jobs, 0);
	assert.deepEqual(refused.refused, ['segment: threshold: less than 1']);
	assert.equal(costLine(refused), 'Next run: cannot run · 1 reason');
	// With an error there is no preview at all.
	const error = nextRun(STEPS, { error: 'no such task', check: ['no such task'] });
	assert.equal(costLine(error), 'Next run: cannot run · 1 reason');
});

test('the nodes that the run deletes, as the Run button counts them', () => {
	const ref = { path: 'plate.zarr/A/1/0', id: 'labels/old' };
	const cost = nextRun(STEPS, answer([{ step: 'segment', jobs: 1 }], { preview: { steps: [{ step: 'segment', jobs: 1 }], deleted: [ref] } }));
	assert.equal(cost.deletes, 1);
	assert.equal(costLine(cost), 'Next run: 1 Segment nuclei · deletes 1');
});
