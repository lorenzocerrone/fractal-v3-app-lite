// Run with `node --test` (pixi run -e app ui-unit).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lines, previewWords, writeWords, authorName, nowOf } from './words.js';

const claude = { kind: 'agent', name: 'Claude' };
const step = (id, name, parameters = {}) => ({
	id,
	name,
	task: { package: 'example-tasks', name: id, version: '1.0.0' },
	parameters,
	primary: { from: [] }
});
const EMPTY = { scans: [], steps: [] };
const ONE = { scans: [], steps: [step('segment', 'Segment nuclei', { threshold: 0.5 })] };
const entry = (action, detail, author = claude) => ({ author, action, time: '2026-12-11T10:00:00+00:00', detail });

test('the numbers of a preview are the numbers of the Run button', () => {
	assert.equal(previewWords({ draft: false, jobs: 2, waiting: 0, blocked: 0, refused: 0 }).text, 'previewed: 2 jobs, nothing blocked');
	assert.equal(previewWords({ draft: false, jobs: 1, waiting: 0, blocked: 0, refused: 0 }).text, 'previewed: 1 job, nothing blocked');
	// The jobs that wait are jobs of the run, as on the button; the title tells them apart.
	assert.deepEqual(previewWords({ draft: true, jobs: 8, waiting: 12, blocked: 8, refused: 1 }), {
		text: 'previewed a draft: 20 jobs, 8 blocked, 1 refused',
		title: '8 start now, 12 wait for them'
	});
	const refused = previewWords({ draft: true, error: 'the workflow is not valid: steps.0.task: Field required' });
	assert.equal(refused.text, 'previewed a draft: the workflow is not valid');
	assert.match(refused.title, /Field required/);
});

test('a write says what changed, and the changes past the second are in its title', () => {
	assert.equal(writeWords(ONE, ONE), null);
	assert.deepEqual(writeWords(EMPTY, ONE), { text: 'added the step Segment nuclei', title: '' });
	const many = writeWords(ONE, {
		scans: [{ id: 'scan', task: { package: 'p', name: 'scan', version: '1' }, parameters: {} }],
		steps: [step('segment', 'Segment nuclei', { threshold: 0.7 }), step('measure', 'Measure')]
	});
	assert.equal(many.text, 'added the scan scan, added the step Measure, and 1 more change');
	assert.match(many.title, /set threshold of the step Segment nuclei to 0.7/);
});

test('the lines of a message keep the order of the server', () => {
	const change = { before: EMPTY, after: ONE, author: claude, time: null };
	const found = lines(
		[
			entry('write', { revision: '2', changed: true }),
			entry('preview', { draft: false, jobs: 2, waiting: 0, blocked: 0, refused: 0 }),
			entry('run', { run: 'abc', number: 3 }),
			entry('version', { id: 'v1', name: 'before the trials' }),
			entry('comparison', { id: 'c1', question: 'Which threshold?' })
		],
		change
	);
	assert.deepEqual(
		found.map((one) => `${one.author} ${one.text}`),
		[
			'Claude added the step Segment nuclei',
			'Claude previewed: 2 jobs, nothing blocked',
			'Claude started run 3',
			'Claude saved the version “before the trials”',
			'Claude asks you to compare: Which threshold?'
		]
	);
	assert.deepEqual(found.map((one) => one.action), ['write', 'preview', 'run', 'version', 'comparison']);
	assert.equal(found[0].time, '2026-12-11T10:00:00+00:00');
});

test('the writes of one message are one line, and a write that changed nothing is none', () => {
	const change = { before: EMPTY, after: ONE, author: claude, time: null };
	const two = lines([entry('write', { changed: true }), entry('preview', { jobs: 0 }), entry('write', { changed: true })], change);
	assert.deepEqual(two.map((one) => one.action), ['write', 'preview']);
	assert.deepEqual(lines([entry('write', { revision: '2', changed: false })], null), []);
	// The page read nothing new for the write: it has no words.
	assert.deepEqual(lines([entry('write', { revision: '2', changed: true })], null), []);
});

test('a write with no entry is a line when an agent made it, and none for a person', () => {
	const time = '2026-12-11T10:00:00+00:00';
	const found = lines([], { before: EMPTY, after: ONE, author: claude, time });
	assert.deepEqual(found, [{ action: 'write', author: 'Claude', time, text: 'added the step Segment nuclei', title: '', link: null }]);
	assert.deepEqual(lines([], { before: EMPTY, after: ONE, author: { kind: 'person' }, time }), []);
	assert.deepEqual(lines([], { before: EMPTY, after: ONE, author: null, time }), []);
	assert.equal(authorName({ kind: 'person' }), 'Someone');
});

test('a line opens what the agent made: the run, the changes of a version, the comparison', () => {
	const found = lines([
		entry('preview', { draft: false, jobs: 2, waiting: 0, blocked: 0, refused: 0 }),
		entry('run', { run: 'abc', number: 3 }),
		entry('version', { id: 'v1', name: 'before the trials' }),
		entry('comparison', { id: 'c1', question: 'Which threshold?' })
	]);
	assert.deepEqual(
		found.map((one) => one.link),
		[null, { show: 'run', id: 'abc', number: 3 }, { show: 'changes', id: 'v1' }, { show: 'comparison', id: 'c1' }]
	);
});

test('what an agent does now: a comparison of its own that waits, else a run of its own', () => {
	const person = { kind: 'person' };
	const run = (state, author, number = 14) => ({ run: `r${number}`, number, state, author });
	const asked = (state, author) => ({ id: 'c1', state, author });
	assert.equal(nowOf([], []), null);
	// What a person does is not the agent's.
	assert.equal(nowOf([run('active', person)], [asked('open', person)]), null);
	assert.equal(nowOf([run('complete', claude)], [asked('chosen', claude)]), null);
	assert.deepEqual(nowOf([run('active', claude)], []), {
		kind: 'running',
		author: 'Claude',
		text: 'run 14 goes on',
		link: { show: 'run', id: 'r14', number: 14 }
	});
	// A choice that waits says more than a run that goes on.
	assert.deepEqual(nowOf([run('active', claude)], [asked('open', claude)]), {
		kind: 'waiting',
		author: 'Claude',
		text: 'waits for your choice',
		link: { show: 'comparison', id: 'c1' }
	});
});
