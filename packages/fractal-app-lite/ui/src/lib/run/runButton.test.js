// Run with `node --test` (pixi run -e app ui-unit).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planTotals, planLine, runProgress, runButton } from './runButton.js';

const step = (name, more = {}) => ({
	step: name,
	jobs: 0,
	waiting: 0,
	exist: 0,
	blocked: 0,
	refused: 0,
	closed: false,
	...more
});
const answer = (steps, more = {}) => ({
	check: [],
	clears: 0,
	...more,
	preview: { steps, deleted: [], not_seen: [], overwrite: [], maybe_overwrite: [], blocked: [], refused: [], ...more.preview }
});
const ref = (path) => ({ path, id: null });

test('the totals of a preview, and nothing to do', () => {
	const first = planTotals(answer([step('convert', { jobs: 8 }), step('segment', { waiting: 8 })]));
	assert.equal(first.work, 16);
	assert.equal(first.nothing, false);
	const done = planTotals(answer([step('convert', { exist: 8, closed: true })]));
	assert.equal(done.nothing, true);
	assert.equal(planTotals(null), null);
	assert.equal(planTotals({ error: 'no' }), null);
	// A clear or a delete is something to do, with no job.
	assert.equal(planTotals(answer([step('a', { exist: 1 })], { clears: 2 })).nothing, false);
	assert.equal(planTotals(answer([step('a')], { preview: { deleted: [ref('x')] } })).nothing, false);
});

test('the button of a run that can start names its jobs', () => {
	const button = runButton({ answer: answer([step('convert', { jobs: 8 }), step('segment', { waiting: 8 })]) });
	assert.equal(button.kind, 'ready');
	assert.equal(button.label, 'Run · 16 jobs');
	assert.equal(button.title, '8 start now, 8 wait for them');
	assert.equal(button.action, 'run');
	assert.equal(button.disabled, false);
	assert.equal(runButton({ answer: answer([step('a', { jobs: 1 })]) }).label, 'Run · 1 job');
});

test('a run that deletes nodes that no job creates again asks first', () => {
	const again = runButton({ answer: answer([step('a', { jobs: 2 })], { preview: { overwrite: [ref('x'), ref('y')] } }) });
	assert.equal(again.action, 'run');
	assert.equal(again.label, 'Run · 2 jobs');
	const gone = runButton({ answer: answer([step('a')], { preview: { deleted: [ref('x'), ref('y'), ref('z')] } }) });
	assert.equal(gone.action, 'confirm');
	assert.equal(gone.label, 'Run · deletes 3');
});

test('nothing to run, a refused request and a workflow that is not valid', () => {
	const nothing = runButton({ answer: answer([step('a', { exist: 4, blocked: 2 })]) });
	assert.equal(nothing.kind, 'nothing');
	assert.equal(nothing.label, 'Nothing to run · 2 blocked');
	assert.equal(nothing.disabled, true);

	const scan = runButton({ answer: answer([step('a')], { check: ['the scan s has not probed'] }) });
	assert.equal(scan.kind, 'refused');
	assert.equal(scan.label, 'Cannot run · 1 reason');
	assert.equal(scan.scan, true);
	const other = runButton({ answer: answer([step('a')], { check: ['the scan s has not probed', 'no task'] }) });
	assert.equal(other.scan, false);
	assert.deepEqual(other.reasons, ['the scan s has not probed', 'no task']);

	const invalid = runButton({ answer: { error: 'the workflow is not valid', check: ['the workflow is not valid'] } });
	assert.equal(invalid.kind, 'invalid');
	assert.equal(invalid.label, 'Cannot run');
});

test('the page waits: no preview yet, a draft that the preview has not read, a busy dataset', () => {
	const ready = answer([step('a', { jobs: 1 })]);
	assert.equal(runButton({}).kind, 'loading');
	assert.equal(runButton({ answer: ready, stale: true }).kind, 'loading');
	const busy = runButton({ answer: ready, busy: 'a sync' });
	assert.equal(busy.kind, 'busy');
	assert.equal(busy.title, 'a sync changes the dataset now');
	assert.equal(runButton({ answer: ready, working: 'run' }).label, 'Starting…');
	assert.equal(runButton({ answer: ready, working: 'scan' }).disabled, true);
});

test('an active run: the button stops it and says how far it is', () => {
	const active = { number: 3, state: 'active', counts: [{ step: 'a', done: 40, failed: 1, waiting: 20 }] };
	const jobs = Array.from({ length: 76 }, () => ({}));
	const progress = runProgress(active, jobs);
	assert.deepEqual(progress, { ended: 41, total: 96 });
	const button = runButton({ active, progress, busy: 'a run' });
	assert.equal(button.label, 'Stop · 41/96');
	assert.equal(button.action, 'stop');
	assert.equal(button.tone, 'danger');
	assert.equal(runButton({ active, progress: runProgress(active) }).label, 'Stop · 41 done');
	assert.equal(runButton({ active, progress, stopping: true }).label, 'Stopping…');
});

test('one line for the next run', () => {
	assert.equal(planLine(planTotals(answer([step('a', { exist: 3 })]))), 'nothing to run');
	const line = planLine(
		planTotals(answer([step('a', { jobs: 6, blocked: 1 })], { preview: { overwrite: [ref('x')], deleted: [ref('y')] } }))
	);
	assert.equal(line, '6 jobs · 1 created again · deletes 1 · 1 blocked');
});
