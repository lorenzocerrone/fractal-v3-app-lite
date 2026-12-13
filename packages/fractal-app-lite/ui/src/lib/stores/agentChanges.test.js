// Run with `node --test` (pixi run -e app ui-unit).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { beforeSide, isBeforeSide, markWrite, stepWords, takeBack, shownStep, runOfOutput } from './agentChanges.js';

const step = (id, name, parameters = {}) => ({
	id,
	name,
	task: { package: 'example-tasks', name: id, version: '1.0.0' },
	parameters,
	primary: { from: [] }
});
const scan = { id: 'images', task: { package: 'example-tasks', name: 'scan', version: '1.0.0' }, parameters: {} };
const flow = (...steps) => ({ scans: [scan], steps });
const BEFORE = flow(step('convert', 'Convert'), step('segment', 'Segment nuclei', { threshold: 1200 }), step('measure', 'Measure'));

test('the workflow before a write is a side of the changes of its own', () => {
	assert.equal(beforeSide('7'), 'before-7');
	assert.ok(isBeforeSide('before-7'));
	assert.ok(!isBeforeSide('run-r1'));
	assert.ok(!isBeforeSide('now'));
	assert.ok(!isBeforeSide(null));
});

test('a write marks the steps that it changed and added, and drops the ones that it removed', () => {
	const after = flow(step('convert', 'Convert'), step('segment', 'Segment nuclei', { threshold: 1000 }), step('trial', 'Trial'));
	const { marks, removed } = markWrite(
		{ measure: { author: 'Claude', time: 't0', side: 'before-3', added: false } },
		{ before: BEFORE, after, author: 'Claude', time: 't1', side: 'before-4' }
	);
	assert.deepEqual(Object.keys(marks).sort(), ['segment', 'trial']);
	assert.deepEqual(marks.segment, { author: 'Claude', time: 't1', side: 'before-4', last: 'before-4', added: false });
	assert.equal(marks.trial.added, true);
	assert.deepEqual(removed, [{ id: 'measure', name: 'Measure' }]);
	// The convert step is as it was: no mark.
	assert.equal(marks.convert, undefined);
});

test('a scan that a write removed is said, and has no mark', () => {
	const after = { scans: [], steps: BEFORE.steps };
	const { marks, removed } = markWrite({}, { before: BEFORE, after, author: 'Claude', time: 't1', side: 'before-4' });
	assert.deepEqual(marks, {});
	assert.deepEqual(removed, [{ id: 'images', name: 'images' }]);
	assert.equal(stepWords(BEFORE, after, 'images').text, 'removed the scan images');
});

test('a second write keeps the side of the first one, and the time of the last', () => {
	const one = flow(step('convert', 'Convert'), step('segment', 'Segment nuclei', { threshold: 1000 }), step('measure', 'Measure'));
	const two = flow(step('convert', 'Convert'), step('segment', 'Segment nuclei', { threshold: 900 }), step('measure', 'Measure'));
	const first = markWrite({}, { before: BEFORE, after: one, author: 'Claude', time: 't1', side: 'before-4' }).marks;
	const second = markWrite(first, { before: one, after: two, author: 'Claude', time: 't2', side: 'before-5' }).marks;
	assert.deepEqual(second.segment, { author: 'Claude', time: 't2', side: 'before-4', last: 'before-5', added: false });
});

test('what changed in one step, and nothing of the others', () => {
	const now = flow(step('convert', 'Convert', { x: 1 }), step('segment', 'Segment nuclei', { threshold: 1000 }), step('measure', 'Measure'));
	assert.equal(stepWords(BEFORE, now, 'segment').text, 'set threshold of the step Segment nuclei to 1000');
	assert.equal(stepWords(BEFORE, BEFORE, 'segment'), null);
	assert.equal(stepWords(BEFORE, flow(step('trial', 'Trial')), 'trial').text, 'added the step Trial');
});

test('take it back: the step of before in its place, and a step that before did not hold goes', () => {
	const now = flow(step('segment', 'Segment nuclei', { threshold: 1000 }), step('convert', 'Convert', { x: 1 }), step('trial', 'Trial'));
	const back = takeBack(now, BEFORE, 'segment');
	assert.deepEqual(back.steps.map((one) => one.id), ['segment', 'convert', 'trial']);
	assert.equal(back.steps[0].parameters.threshold, 1200);
	// The other steps are as they are now.
	assert.equal(back.steps[1].parameters.x, 1);
	assert.deepEqual(takeBack(now, BEFORE, 'trial').steps.map((one) => one.id), ['segment', 'convert']);
	assert.equal(takeBack(now, BEFORE, 'measure'), null);
	// A copy: the workflow of before does not change.
	back.steps[0].parameters.threshold = 5;
	assert.equal(BEFORE.steps[1].parameters.threshold, 1200);
});

test('the step that the step editor shows', () => {
	assert.equal(shownStep(BEFORE, 'measure'), 'measure');
	assert.equal(shownStep(BEFORE, 'images'), 'images');
	assert.equal(shownStep(BEFORE, 'gone'), 'convert');
	assert.equal(shownStep(BEFORE, null), 'convert');
	assert.equal(shownStep({ scans: [scan], steps: [] }, null), 'images');
	assert.equal(shownStep(null, null), null);
});

test('the run that made the nodes of an output: the newest one', () => {
	const node = (run) => ({ path: `p/${run}`, job_mark: { run, job: 'j' } });
	const runs = [{ run: 'r3' }, { run: 'r2' }, { run: 'r1' }];
	assert.equal(runOfOutput([node('r1'), node('r2')], runs).run, 'r2');
	assert.equal(runOfOutput([node('r1'), { path: 'scanned', job_mark: null }], runs).run, 'r1');
	assert.equal(runOfOutput([], runs), null);
});
