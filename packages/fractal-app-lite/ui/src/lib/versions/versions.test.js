// Run with `node --test` (pixi run -e app ui-unit).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { authorMark, sinceWords, when, compareAddress, offer } from './versions.js';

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

test('the address of a comparison, and of the comparisons of a dataset', () => {
	assert.equal(compareAddress('my plate', 'c2'), '/compare/my%20plate?id=c2');
	assert.equal(compareAddress('demo'), '/compare/demo');
});

test('the offer opens the one comparison that waits, or the list of them', () => {
	const claude = { kind: 'agent', name: 'Claude' };
	const one = { id: 'c1', question: 'Which threshold?', author: claude, state: 'open' };
	const two = { id: 'c2', question: 'Which label?', author: { kind: 'person' }, state: 'open' };
	assert.equal(offer('demo', []), null);
	const single = offer('demo', [one]);
	assert.equal(single.href, '/compare/demo?id=c1');
	assert.match(single.text, /^Claude asks/);
	assert.equal(single.question, 'Which threshold?');
	assert.deepEqual(single.ids, ['c1']);
	const both = offer('demo', [one, two]);
	assert.equal(both.href, '/compare/demo');
	assert.deepEqual(both.ids, ['c1', 'c2']);
	// One that the person put aside is not offered again; a new one is.
	assert.deepEqual(offer('demo', [one, two], ['c1']).ids, ['c2']);
	assert.equal(offer('demo', [one, two], ['c1', 'c2']), null);
	// A chosen one waits for nothing.
	assert.equal(offer('demo', [{ ...one, state: 'chosen' }]), null);
});
