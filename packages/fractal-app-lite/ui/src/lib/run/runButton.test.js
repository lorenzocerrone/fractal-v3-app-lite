// Run with `node --test` (pixi run -e app ui-unit).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planTotals, planLine, runProgress, runButton, fates, GROUPS } from './runButton.js';
import { STATES } from '../words.js';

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
	assert.equal(button.jobs, 16);
	assert.equal(button.deletes, 0);
	assert.match(button.label, /16/);
	assert.equal(button.title, '8 start now, 8 wait for them');
	assert.equal(button.action, 'run');
	assert.equal(button.disabled, false);
	assert.equal(runButton({ answer: answer([step('a', { jobs: 1 })]) }).jobs, 1);
});

test('a run that deletes nodes that no job creates again asks first', () => {
	const again = runButton({ answer: answer([step('a', { jobs: 2 })], { preview: { overwrite: [ref('x'), ref('y')] } }) });
	assert.equal(again.action, 'run');
	assert.deepEqual([again.jobs, again.deletes], [2, 0]);
	const gone = runButton({ answer: answer([step('a')], { preview: { deleted: [ref('x'), ref('y'), ref('z')] } }) });
	assert.equal(gone.action, 'confirm');
	assert.deepEqual([gone.jobs, gone.deletes], [0, 3]);
});

test('a node that no job can create again is deleted, and the run asks first', () => {
	// A step less and a change above it: the preview has the nodes of the step in the
	// group of the nodes that they come from, and the answer says that they are gone.
	const found = answer([step('segment', { jobs: 2 })], {
		preview: { overwrite: [ref('label'), ref('table'), ref('well')], maybe_overwrite: [ref('other')] },
		gone: [ref('well'), ref('other')]
	});
	assert.deepEqual(fates(found), {
		deleted: [ref('well'), ref('other')],
		not_seen: [],
		overwrite: [ref('label'), ref('table')],
		maybe_overwrite: []
	});
	const totals = planTotals(found);
	assert.deepEqual([totals.deleted, totals.overwrite, totals.maybe_overwrite, totals.deletes], [2, 2, 0, 2]);
	const button = runButton({ answer: found });
	assert.deepEqual([button.jobs, button.deletes], [2, 2]);
	assert.equal(button.action, 'confirm');
	assert.equal(planLine(totals), `2 jobs · 2 ${STATES.rerun.word} · deletes 2`);
	// With no such node, the groups are the ones of the preview.
	const plain = answer([step('a')], { preview: { deleted: [ref('x')], overwrite: [ref('y')] } });
	assert.deepEqual(fates(plain).deleted, [ref('x')]);
	assert.deepEqual(fates(plain).overwrite, [ref('y')]);
	assert.equal(fates(null), null);
	assert.equal(fates({ error: 'no' }), null);
});

test('nothing to run, a refused request and a workflow that is not valid', () => {
	const nothing = runButton({ answer: answer([step('a', { exist: 4, blocked: 2 })]) });
	assert.equal(nothing.kind, 'nothing');
	assert.equal(nothing.blocked, 2);
	assert.equal(nothing.jobs, 0);
	// The blocked jobs are on every path: a run that can start, and one that cannot.
	assert.equal(runButton({ answer: answer([step('a', { jobs: 3, blocked: 1 })]) }).blocked, 1);
	assert.equal(runButton({ answer: answer([step('a', { jobs: 3 })]) }).blocked, 0);
	assert.equal(runButton({}).blocked, 0);
	assert.equal(nothing.disabled, true);

	const scan = runButton({ answer: answer([step('a')], { check: ['the scan s has not probed'] }) });
	assert.equal(scan.kind, 'refused');
	assert.equal(scan.reasons.length, 1);
	assert.equal(scan.scan, true);
	const other = runButton({ answer: answer([step('a')], { check: ['the scan s has not probed', 'no task'] }) });
	assert.equal(other.scan, false);
	assert.deepEqual(other.reasons, ['the scan s has not probed', 'no task']);

	const invalid = runButton({ answer: { error: 'the workflow is not valid', check: ['the workflow is not valid'] } });
	assert.equal(invalid.kind, 'invalid');
	assert.equal(invalid.disabled, true);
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
	assert.equal(line, `6 jobs · 1 ${STATES.rerun.word} · deletes 1 · 1 ${STATES.blocked.word}`);
});

test('the groups of the plan say the states of the glossary', () => {
	assert.deepEqual(
		GROUPS.map((one) => one[4]),
		['deleted', 'deleted', 'rerun', 'maybe']
	);
	const overwrite = GROUPS.find(([group]) => group === 'overwrite');
	assert.equal(overwrite[2], STATES.rerun.word);
	assert.equal(overwrite[1], STATES.rerun.tone);
});
