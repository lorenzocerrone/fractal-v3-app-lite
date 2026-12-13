import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countsIn, ranIn, lastRunOf, activeRun, parametersIn, same, differences, notes, valueText, outputsOf, firstExample } from './stepRuns.js';

const run = (number, state, counts) => ({ run: `r${number}`, number, state, counts });

test('the last run of a step is the newest run that ended and ran jobs of it', () => {
	const runs = [
		run(4, 'active', [{ step: 'segment', done: 2, failed: 0 }]),
		run(3, 'complete', [{ step: 'segment', done: 0, failed: 0, exist: 8 }]),
		run(2, 'failed', [{ step: 'segment', done: 5, failed: 3 }]),
		run(1, 'complete', [{ step: 'segment', done: 8, failed: 0 }])
	];
	assert.equal(lastRunOf(runs, 'segment').number, 2);
	assert.equal(ranIn(runs[2], 'segment'), 8);
	assert.equal(lastRunOf(runs, 'measure'), null);
	assert.equal(lastRunOf([], 'segment'), null);
	assert.equal(countsIn(runs[0], 'measure'), null);
	assert.equal(activeRun(runs).number, 4);
	assert.equal(activeRun(runs.slice(1)), null);
});

test('the parameters of a step in the copy of a run, and none for a step that it does not have', () => {
	const workflow = { steps: [{ id: 'segment', parameters: { threshold: 0.4 } }, { id: 'measure' }] };
	assert.deepEqual(parametersIn(workflow, 'segment'), { threshold: 0.4 });
	assert.deepEqual(parametersIn(workflow, 'measure'), {});
	assert.equal(parametersIn(workflow, 'renamed'), null);
	assert.equal(parametersIn(null, 'segment'), null);
});

test('two values as written: the order of the keys does not count, no value is no value', () => {
	assert.ok(same({ a: 1, b: [1, { c: 2, d: 3 }] }, { b: [1, { d: 3, c: 2 }], a: 1 }));
	assert.ok(same(undefined, undefined));
	assert.ok(!same(undefined, null));
	assert.ok(!same(1200, 1000));
	assert.ok(!same([1, 2], [2, 1]));
});

test('a run used another value: the value, or the default when it held none', () => {
	const names = ['threshold', 'min_size', 'label_name'];
	const found = differences({ threshold: 1000, label_name: 'nuclei' }, { threshold: 1200, min_size: 5, label_name: 'nuclei' }, names);
	assert.deepEqual(found, { threshold: { value: 1200, set: true }, min_size: { value: 5, set: true } });
	assert.deepEqual(differences({ threshold: 1000 }, {}, names), { threshold: { value: undefined, set: false } });
	assert.deepEqual(differences({ threshold: 1000 }, null, names), {});
	// A name that the form does not show has no note.
	assert.deepEqual(differences({}, { other: 1 }, names), {});
});

test('the notes: "used" by the last run, and "uses" by the run that goes on', () => {
	const names = ['threshold', 'min_size'];
	const last = { number: 13, parameters: { threshold: 1200 } };
	// No run goes on: the last run of the step, where the draft differs.
	assert.deepEqual(notes({ threshold: 1000 }, names, last), {
		threshold: { run: 13, value: 1200, set: true, kind: 'used' }
	});
	assert.deepEqual(notes({ threshold: 1200 }, names, last), {});
	assert.deepEqual(notes({ threshold: 1000 }, names, null), {});
	// Run 14 goes on with 1000, which the draft has: it differs from run 13 only.
	const active = { number: 14, parameters: { threshold: 1000 } };
	assert.deepEqual(notes({ threshold: 1000 }, names, last, active), {
		threshold: { run: 14, value: 1000, set: true, kind: 'uses' }
	});
	// An edit during the run: the run keeps its value.
	assert.deepEqual(notes({ threshold: 1000, min_size: 3 }, names, last, active), {
		threshold: { run: 14, value: 1000, set: true, kind: 'uses' },
		min_size: { run: 14, value: undefined, set: false, kind: 'uses' }
	});
	// A run goes on whose copy the page has not read yet: no note, not the last run's.
	assert.deepEqual(notes({ threshold: 1000 }, names, last, { number: 14, parameters: null }), {});
});

test('a value beside a parameter', () => {
	assert.equal(valueText(1200), '1200');
	assert.equal(valueText('nuclei'), 'nuclei');
	assert.equal(valueText(null), 'none');
	assert.equal(valueText(true), 'true');
	assert.equal(valueText({ label: 'DAPI' }), '{"label":"DAPI"}');
});

test('the outputs of a step for the example: made by it, or made again for it; a picture first, near the example', () => {
	const key = (node) => `${node.path}|${node.id ?? ''}`;
	const shows = (node) => node.state !== 'no_data';
	const nodes = [
		{ path: 'p/A/1/0/tables/nuclei', type: 'table', owner: 'segment', output: 'table' },
		{ path: 'p/A/2/0/labels/nuclei', type: 'label', owner: 'segment', output: 'label' },
		{ path: 'p/A/1/0/labels/nuclei', type: 'label', owner: null, output: 'label' },
		{ path: 'p/A/3/0/labels/nuclei', type: 'label', owner: 'segment', output: 'label', state: 'no_data' },
		{ path: 'p/A/1/0/labels/cells', type: 'label', owner: 'cells', output: 'label' }
	];
	const coming = [{ step: 'segment', path: 'p/A/1/0/labels/nuclei', id: null, output: 'label' }];
	const found = outputsOf(nodes, 'segment', coming, ['label', 'table'], key, shows);
	assert.deepEqual(
		found.map((node) => node.path),
		['p/A/1/0/labels/nuclei', 'p/A/2/0/labels/nuclei', 'p/A/1/0/tables/nuclei']
	);
	assert.equal(firstExample(found, 'p/A/2/0').path, 'p/A/2/0/labels/nuclei');
	assert.equal(firstExample(found, 'p/B/1/0').path, 'p/A/1/0/labels/nuclei');
	assert.equal(firstExample(found).path, 'p/A/1/0/labels/nuclei');
	assert.equal(firstExample([found[2]]).type, 'table');
	assert.equal(firstExample([]), null);
});
