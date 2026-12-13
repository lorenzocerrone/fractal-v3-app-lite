import { test } from 'node:test';
import assert from 'node:assert/strict';
import { valueText, whyParts, partText, why, reasonOf, thenAndNow } from './reasons.js';

const step = (fields) => ({ step: 's', new: 0, changed: 0, again: 0, task: [], parameters: [], inputs: [], more: 0, ...fields });
const names = { segment: 'Segment nuclei', measure: 'Measure' };
const nameOf = (id) => names[id] ?? id;

test('a value is short: a text as it is, anything else as JSON, no value a dash', () => {
	assert.equal(valueText(0.5), '0.5');
	assert.equal(valueText('DAPI'), 'DAPI');
	assert.equal(valueText(true), 'true');
	assert.equal(valueText(null), 'null');
	assert.equal(valueText(undefined), '–');
	assert.equal(valueText({ a: [1, 2] }), '{"a":[1,2]}');
	const long = { channels: ['DAPI', 'GFP', 'mCherry', 'Cy5'] };
	assert.equal(valueText(long).length, 24);
	assert.ok(valueText(long).endsWith('…'));
	assert.equal(valueText(long, { whole: true }), JSON.stringify(long));
});

test('a parameter that changed says its name and its two values, as T1 writes it', () => {
	const parts = whyParts(step({ changed: 22, parameters: [{ name: 'threshold', before: 1200, now: 1000, jobs: 22 }] }));
	assert.equal(parts.length, 1);
	assert.equal(parts[0].kind, 'parameter');
	assert.equal(parts[0].name, 'threshold');
	assert.equal(partText(parts[0]), 'threshold changed · 1200 → 1000');
	assert.equal(parts[0].partial, false);
});

test('a parameter with two values before says its name only; a side with no value is a dash', () => {
	const parts = whyParts(
		step({
			changed: 4,
			parameters: [
				{ name: 'threshold', before: 0.5, now: 0.3, jobs: 3 },
				{ name: 'threshold', before: 0.4, now: 0.3, jobs: 1 },
				{ name: 'min_size', now: 40, jobs: 4 }
			]
		})
	);
	assert.deepEqual(
		parts.map(partText),
		['threshold changed', 'min_size changed · – → 40']
	);
	assert.equal(parts[0].jobs, 4);
	assert.match(parts[0].title, /0\.5 → 0\.3 · 0\.4 → 0\.3/);
});

test('an input made again says the steps after which it runs, by their names; another node says its input', () => {
	const parts = whyParts(
		step({
			changed: 22,
			inputs: [
				{ name: 'label', after: ['segment'], jobs: 22 },
				{ name: 'image', after: [], jobs: 2 }
			]
		}),
		nameOf
	);
	assert.deepEqual(parts.map(partText), ['after Segment nuclei', 'image changed · 2 jobs']);
	assert.deepEqual(parts.map((one) => one.kind), ['input', 'input']);
});

test('the version of the task, then the parameters, the inputs, the new jobs and the jobs again', () => {
	const parts = whyParts(
		step({
			new: 2,
			changed: 4,
			again: 1,
			task: [{ before: '1.0.0', now: '1.1.0', jobs: 4 }],
			parameters: [{ name: 'threshold', before: 0.5, now: 0.3, jobs: 4 }],
			inputs: [{ name: 'label', after: ['segment'], jobs: 4 }]
		}),
		nameOf
	);
	assert.deepEqual(
		parts.map((one) => one.kind),
		['task', 'parameter', 'input', 'new', 'again']
	);
	assert.equal(partText(parts[0]), 'task changed · 1.0.0 → 1.1.0 · 4 jobs');
	assert.equal(partText(parts[3]), 'new · 2 jobs');
});

test('jobs that are all new say "new", with no count; changed jobs with nothing else say "changed"', () => {
	assert.deepEqual(whyParts(step({ new: 3 })).map(partText), ['new']);
	assert.deepEqual(whyParts(step({ changed: 3 })).map((one) => one.kind), ['hash']);
	assert.deepEqual(whyParts(null), []);
});

test('the column shows two parts, and counts the others with the groups that the server left out', () => {
	const answer = why(
		step({
			changed: 2,
			parameters: [
				{ name: 'a', before: 1, now: 2, jobs: 2 },
				{ name: 'b', before: 1, now: 2, jobs: 2 },
				{ name: 'c', before: 1, now: 2, jobs: 2 }
			],
			more: 4
		})
	);
	assert.equal(answer.shown.length, 2);
	assert.equal(answer.parts.length, 3);
	assert.equal(answer.more, 5);
	assert.equal(answer.title.split('\n').length, 3);
	assert.equal(answer.words, 'a changed · 1 → 2, b changed · 1 → 2, c changed · 1 → 2, 4 more that the server does not list');
	assert.deepEqual(why(undefined), { parts: [], shown: [], more: 0, words: '', title: '' });
});

test('the words for a reader of the screen hold the values whole, the cell cuts them', () => {
	const long = 'a'.repeat(40);
	const answer = why(step({ changed: 1, parameters: [{ name: 'path', before: 'b', now: long, jobs: 1 }] }));
	assert.ok(answer.shown[0].values.endsWith('…'));
	assert.equal(answer.shown[0].whole, `b → ${long}`);
	assert.equal(answer.words, `path changed · b → ${long}`);
});

test('two inputs made again by the same steps are one part, with their jobs summed up to the jobs of the step', () => {
	const parts = whyParts(
		step({
			changed: 22,
			inputs: [
				{ name: 'label', after: ['segment'], jobs: 22 },
				{ name: 'mask', after: ['segment'], jobs: 22 },
				{ name: 'table', after: ['measure'], jobs: 5 }
			]
		}),
		nameOf
	);
	assert.deepEqual(parts.map(partText), ['after Segment nuclei', 'after Measure · 5 jobs']);
	assert.equal(parts[0].jobs, 22);
	assert.equal(parts[0].partial, false);
	assert.match(parts[0].title, /label, mask/);
	assert.equal('names' in parts[0], false);
});

test('changed jobs past the jobs of the named reasons differ by the hash only, and say so with their count', () => {
	const parts = whyParts(step({ changed: 5, parameters: [{ name: 'threshold', before: 0.5, now: 0.3, jobs: 3 }] }));
	assert.deepEqual(parts.map(partText), ['threshold changed · 0.5 → 0.3 · 3 jobs', 'changed · 2 jobs']);
	assert.equal(parts[1].kind, 'hash');
	// With groups that the server left out, the page cannot tell.
	const left = whyParts(step({ changed: 5, parameters: [{ name: 'threshold', before: 0.5, now: 0.3, jobs: 3 }], more: 1 }));
	assert.deepEqual(left.map((one) => one.kind), ['parameter']);
});

test('the reason of a node is the one whose job of before made it', () => {
	const reasons = [
		{ step: 'segment', nodes: [{ path: 'p/labels/nuclei', id: null }] },
		{ step: 'measure', nodes: [{ path: 'p/tables/nuclei', id: null }, { path: 'p', id: 'row' }] }
	];
	assert.equal(reasonOf(reasons, { path: 'p/tables/nuclei', id: null }).step, 'measure');
	assert.equal(reasonOf(reasons, { path: 'p', id: 'row' }).step, 'measure');
	assert.equal(reasonOf(reasons, { path: 'p' }), null);
	assert.equal(reasonOf(undefined, { path: 'p' }), null);
});

test('then and now: the values of the job, and the ones of the workflow where they changed', () => {
	const given = { label_name: 'nuclei', threshold: 0.5, old: 1 };
	const reason = {
		task: { before: '1.0.0', now: '1.1.0' },
		parameters: [
			{ name: 'threshold', before: 0.5, now: 0.3 },
			{ name: 'old', before: 1 },
			{ name: 'min_size', now: 40 }
		]
	};
	const answer = thenAndNow(given, reason, false);
	assert.equal(answer.now, true);
	assert.deepEqual(answer.task, { before: '1.0.0', now: '1.1.0' });
	assert.deepEqual(answer.rows, [
		{ name: 'label_name', before: 'nuclei', after: 'nuclei', changed: false },
		{ name: 'threshold', before: 0.5, after: 0.3, changed: true },
		{ name: 'old', before: 1, after: undefined, changed: true },
		{ name: 'min_size', before: undefined, after: 40, changed: true }
	]);
});

test('then and now: a node that is current has the same values now; with no reason and not current, now is unknown', () => {
	const given = { threshold: 0.5 };
	assert.deepEqual(thenAndNow(given, null, true), {
		now: true,
		rows: [{ name: 'threshold', before: 0.5, after: 0.5, changed: false }],
		task: null
	});
	const unknown = thenAndNow(given, null, false);
	assert.equal(unknown.now, false);
	assert.equal(unknown.rows[0].after, undefined);
	assert.deepEqual(thenAndNow(null, null, true).rows, []);
});
