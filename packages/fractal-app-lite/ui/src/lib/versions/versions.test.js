// Run with `node --test` (pixi run -e app ui-unit).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { authorMark, sinceWords, when, offer, dayTime, historyRows, againstWords, sideOf, placeOf, changeRows, marksOf, removedOf, changesOf } from './versions.js';
import { diff } from '../workflow/diff.js';

const step = (id, name, parameters = {}) => ({
	id,
	name,
	task: { package: 'example-tasks', name: id, version: '1.0.0' },
	parameters,
	primary: { from: [] }
});
const workflow = (...steps) => ({ scans: [], steps });

test('a version says who made it: a person, an agent by its name, or a run', () => {
	assert.deepEqual(
		[{ kind: 'person' }, { kind: 'agent', name: 'Claude' }, { kind: 'run', name: 'run 3' }].map((one) => authorMark(one).kind),
		['person', 'agent', 'run']
	);
	assert.equal(authorMark({ kind: 'agent', name: 'Claude' }).label, 'Claude');
	// An author that the page does not know is a person: a request without a name is one.
	assert.equal(authorMark(null).kind, 'person');
	assert.equal(authorMark({ kind: 'agent' }).kind, 'agent');
});

test('what changed since a version is said against the workflow of now', () => {
	const before = workflow(step('segment', 'Segment nuclei', { threshold: 0.5 }));
	assert.deepEqual(sinceWords(before, before), []);
	const now = workflow(step('segment', 'Segment nuclei', { threshold: 0.4 }), step('trial', 'Trial'));
	assert.deepEqual(sinceWords(before, now), ['added the step Trial', 'set threshold of the step Segment nuclei to 0.4']);
	// A copy of a run writes each default out: it says the same as the draft.
	const copy = workflow({ ...step('segment', 'Segment nuclei', { threshold: 0.5 }), temporary: false, secondary: {} });
	assert.deepEqual(sinceWords(copy, before), []);
});

test('the time of a version is the clock today, and the day too before', () => {
	const today = new Date('2026-12-11T15:00:00');
	assert.doesNotMatch(when('2026-12-11T09:30:00', today), /Dec|12\/11/);
	assert.notEqual(when('2026-12-10T09:30:00', today), when('2026-12-11T09:30:00', today));
	assert.equal(when(null, today), '');
});

test('the offer opens the one comparison that waits, or the list of them', () => {
	const claude = { kind: 'agent', name: 'Claude' };
	const one = { id: 'c1', question: 'Which threshold?', author: claude, state: 'open' };
	const two = { id: 'c2', question: 'Which label?', author: { kind: 'person' }, state: 'open' };
	assert.equal(offer('demo', []), null);
	const single = offer('demo', [one]);
	assert.equal(single.href, '/projects/demo?show=comparison&comparison=c1');
	assert.match(single.text, /^Claude asks/);
	assert.equal(single.question, 'Which threshold?');
	assert.deepEqual(single.ids, ['c1']);
	const both = offer('demo', [one, two]);
	assert.equal(both.href, '/projects/demo?show=history');
	assert.deepEqual(both.ids, ['c1', 'c2']);
	// One that the person put aside is not offered again; a new one is.
	assert.deepEqual(offer('demo', [one, two], ['c1']).ids, ['c2']);
	assert.equal(offer('demo', [one, two], ['c1', 'c2']), null);
	// A chosen one waits for nothing.
	assert.equal(offer('demo', [{ ...one, state: 'chosen' }]), null);
});

test('a row of the history says today and yesterday, and the day before them', () => {
	const today = new Date('2026-12-11T15:00:00');
	assert.match(dayTime('2026-12-11T09:30:00', today), /^today /);
	assert.match(dayTime('2026-12-10T09:30:00', today), /^yesterday /);
	assert.doesNotMatch(dayTime('2026-12-01T09:30:00', today), /today|yesterday/);
	assert.equal(dayTime(null, today), '');
});

test('the history is the runs and the saved versions, the newest first', () => {
	const run = (id, number, started) => ({ run: id, number, started });
	const runs = [run('b', 2, '2026-12-11T12:00:00Z'), run('a', 1, '2026-12-10T12:00:00Z')];
	const list = [
		{ id: 'run-b', name: 'run 2', time: '2026-12-11T12:00:00Z' },
		{ id: 'v2', name: 'Two', time: '2026-12-11T13:00:00Z' },
		{ id: 'v1', name: 'One', time: '2026-12-10T18:00:00Z' },
		{ id: 'run-a', name: 'run 1', time: '2026-12-10T12:00:00Z' },
		{ id: 'v0', name: 'Zero', time: '2026-12-09T18:00:00Z' }
	];
	const rows = historyRows(runs, list);
	// The copy of a run is the row of the run, not a version of its own.
	assert.deepEqual(rows.map((row) => row.key), ['v2', 'b', 'v1', 'a', 'v0']);
	assert.deepEqual(rows.map((row) => row.version), ['v2', 'run-b', 'v1', 'run-a', 'v0']);
	assert.equal(rows[1].kind, 'run');
	// With older runs on the server, a version older than the last run waits for them.
	assert.deepEqual(historyRows(runs, list, true).map((row) => row.key), ['v2', 'b', 'v1', 'a']);
	// Without the runs (the filter "Versions"), every version is there.
	assert.deepEqual(historyRows([], list, true).map((row) => row.key), ['v2', 'v1', 'v0']);
	assert.deepEqual(historyRows([], null), []);
});

test('against now is "same" or a count of changes', () => {
	assert.equal(againstWords(0), 'same');
	assert.equal(againstWords(1), '1 change');
	assert.equal(againstWords(4), '4 changes');
});

test('a side of the changes is now, a run by its number, or a version by its name', () => {
	const runs = [{ run: 'a', number: 11, started: '2026-12-10T12:00:00Z' }];
	const list = [{ id: 'v1', name: 'Before the trials', time: '2026-12-10T18:00:00Z' }, { id: 'run-z', name: 'run 3', time: 'x' }];
	assert.equal(sideOf('now').now, true);
	assert.equal(sideOf('run-a', runs, list).label, 'Run 11');
	// A run that the page did not read yet: its number from the name of its version.
	assert.equal(sideOf('run-z', runs, list).label, 'Run 3');
	assert.equal(sideOf('v1', runs, list).label, 'Before the trials');
	assert.equal(sideOf('v9', runs, list).known, false);
});

const scan = { id: 'scan', name: 'Scan raw data', task: { package: 'p', name: 'scan', version: '1' }, parameters: {} };
const flow = (...steps) => ({ scans: [scan], steps });

test('a step is where it is: after the one before it, or after the scan', () => {
	const two = flow(step('convert', 'Convert'), step('segment', 'Segment nuclei'));
	assert.equal(placeOf(two, 'segment'), 'after Convert');
	assert.equal(placeOf(two, 'convert'), 'after Scan raw data');
	assert.equal(placeOf(workflow(step('convert', 'Convert')), 'convert'), 'first');
	assert.equal(placeOf(two, 'nothing'), '');
});

test('the rows of the changes: a step added or removed with its place, one row for each part', () => {
	const before = flow(step('convert', 'Convert'), step('denoise', 'Denoise'), step('segment', 'Segment nuclei', { threshold: 1500 }));
	const after = flow(step('convert', 'Convert'), step('segment', 'Segment nuclei', { threshold: 1000, min_size: 30 }), step('cells', 'Segment cells'));
	const changes = diff(before, after);
	const rows = changeRows(changes, before, after);
	const removed = rows.find((row) => row.change === 'removed');
	assert.deepEqual([removed.name, removed.key, removed.what, removed.before, removed.after], ['Denoise', 'step', 'step', 'after Convert', '–']);
	const added = rows.find((row) => row.change === 'added');
	assert.deepEqual([added.before, added.after], ['–', 'after Segment nuclei']);
	const parts = rows.filter((row) => row.id === 'segment');
	assert.deepEqual(parts.map((row) => [row.key, row.before, row.after, row.value, row.first]), [
		['threshold', '1500', '1000', true, true],
		['min_size', 'not given', '30', true, false]
	]);
});

test('the marks of the graph: changed with its count, added; and the steps removed', () => {
	const before = flow(step('convert', 'Convert'), step('denoise', 'Denoise'), step('segment', 'Segment nuclei', { threshold: 1 }));
	const after = flow(step('convert', 'Convert'), step('segment', 'Segment nuclei', { threshold: 2, size: 3 }), step('cells', 'Segment cells'));
	const changes = changesOf(before, after);
	assert.deepEqual(marksOf(changes), { segment: { mark: 'changed', count: 2 }, cells: { mark: 'added', count: null } });
	assert.deepEqual(removedOf(changes).map((one) => one.id), ['denoise']);
	assert.equal(changesOf(null, after), null);
});
