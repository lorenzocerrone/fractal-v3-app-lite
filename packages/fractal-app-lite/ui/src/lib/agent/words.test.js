// Run with `node --test` (pixi run -e app ui-unit).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lines, previewWords, projectWords, writeWords, authorName, nowOf, pastLines, merge } from './words.js';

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

test('an edit of the project says what changed: the title, the description, or the two', () => {
	assert.deepEqual(projectWords({ changed: ['title'] }), { text: 'changed the title of the project', title: '' });
	assert.deepEqual(projectWords({ changed: ['description'] }), { text: 'changed the description of the project', title: '' });
	assert.equal(projectWords({ changed: ['title', 'description'] }).text, 'changed the title and the description of the project');
	assert.equal(projectWords({ changed: ['description', 'title'] }).text, 'changed the title and the description of the project');
	// An entry that names neither is no line.
	assert.equal(projectWords({ changed: [] }), null);
	assert.equal(projectWords({}), null);

	// A line as the one of a preview: it opens nothing, and the server keeps none of
	// it, so it has no key and is there until a reload.
	const found = lines([entry('project', { changed: ['title'] }), entry('project', { changed: [] }), entry('project', { changed: ['title'] }, { kind: 'person' })]);
	assert.deepEqual(found, [{ action: 'project', author: 'Claude', time: '2026-12-11T10:00:00+00:00', text: 'changed the title of the project', title: '', link: null, key: null }]);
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
	assert.deepEqual(found, [{ action: 'write', author: 'Claude', time, text: 'added the step Segment nuclei', title: '', link: null, key: null }]);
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

test('a line says what it is of: the run, the version, the comparison, the revision of a write', () => {
	const change = { before: EMPTY, after: ONE, revision: '7', author: claude, time: null };
	const found = lines(
		[
			entry('write', { revision: '6', changed: true }),
			entry('write', { revision: '7', changed: true }),
			entry('preview', { draft: false, jobs: 2, waiting: 0, blocked: 0, refused: 0 }),
			entry('run', { run: 'abc', number: 3 }),
			entry('version', { id: 'v1', name: 'before the trials' }),
			entry('comparison', { id: 'c1', question: 'Which threshold?' })
		],
		change
	);
	// The writes of one message are one line, of the revision that the page read.
	assert.deepEqual(found.map((one) => one.key), ['write:7', null, 'run:abc', 'version:v1', 'comparison:c1']);
});

const person = { kind: 'person' };
const KEPT = {
	runs: [
		{ run: 'r2', number: 2, started: '2026-12-11T10:40:00+00:00', author: claude },
		{ run: 'r1', number: 1, started: '2026-12-11T09:00:00+00:00', author: person }
	],
	versions: [
		{ id: 'run-r2', name: 'run 2', time: '2026-12-11T10:40:00+00:00', author: { kind: 'run', name: 'run 2' } },
		{ id: 'v2', name: 'mine', time: '2026-12-11T10:30:00+00:00', author: person },
		{ id: 'v1', name: 'before the lower threshold', time: '2026-12-11T10:39:00+00:00', author: claude }
	],
	comparisons: [
		{ id: 'c1', question: 'Which one?', author: person, state: 'chosen' },
		{ id: 'c2', question: 'Which threshold?', author: claude, state: 'chosen' },
		{ id: 'c3', question: 'And now?', author: claude, state: 'open' }
	],
	write: { revision: '9', author: claude, time: '2026-12-11T10:38:00+00:00' }
};

test('what the server keeps of an agent: its runs, its versions, its comparisons, its last write', () => {
	const found = pastLines(KEPT);
	assert.deepEqual(
		found.map((one) => [one.key, one.text, one.link]),
		[
			['run:r2', 'started run 2', { show: 'run', id: 'r2', number: 2 }],
			['version:v1', 'saved the version “before the lower threshold”', { show: 'changes', id: 'v1' }],
			['comparison:c2', 'asked you to compare: Which threshold?', { show: 'comparison', id: 'c2' }],
			['comparison:c3', 'asks you to compare: And now?', { show: 'comparison', id: 'c3' }],
			['write:9', 'changed the workflow', null]
		]
	);
	assert.ok(found.every((one) => one.author === 'Claude' && one.action));
	// The server keeps no time of a comparison.
	assert.equal(found[2].time, null);
	assert.equal(found[0].time, '2026-12-11T10:40:00+00:00');
	// A last write of a person is no line, and so is nothing.
	assert.deepEqual(pastLines({ write: { revision: '9', author: person, time: null } }), []);
	assert.deepEqual(pastLines(), []);
});

test('the list merges what the server keeps and what the page saw, without doubles, the newest first', () => {
	const past = pastLines(KEPT).map((one) => ({ ...one, id: `kept:${one.key}` }));
	const live = [
		// The page saw the write: its words say more than the ones of the server.
		{ id: 1, action: 'write', key: 'write:9', time: '2026-12-11T10:38:00+00:00', text: 'set threshold of the step Segment nuclei to 1000' },
		{ id: 2, action: 'preview', key: null, time: '2026-12-11T10:38:30+00:00', text: 'previewed: 22 jobs' },
		{ id: 3, action: 'run', key: 'run:r2', time: '2026-12-11T10:40:01+00:00', text: 'started run 2' },
		{ id: 4, action: 'preview', key: null, time: '2026-12-11T10:41:00+00:00', text: 'previewed: 0 jobs' }
	];
	const found = merge(past, live);
	assert.deepEqual(
		found.map((one) => one.id),
		// The comparisons have no time: after the others, the last opened first.
		[4, 3, 'kept:version:v1', 2, 1, 'kept:comparison:c3', 'kept:comparison:c2']
	);
	// At most so many, the newest.
	assert.deepEqual(merge(past, live, 2).map((one) => one.id), [4, 3]);
	// Lines of one time keep the order in which they came, the last first.
	const same = '2026-12-11T10:00:00+00:00';
	assert.deepEqual(merge([], [{ id: 1, time: same }, { id: 2, time: same }]).map((one) => one.id), [2, 1]);
	assert.deepEqual(merge(), []);
});
