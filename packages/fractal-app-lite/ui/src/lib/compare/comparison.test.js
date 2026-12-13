// Run with `node --test` (pixi run -e app ui-unit).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { comparable, compareAddress, differs, keptLetter, labelName, madeOf, request, sidesOf, stateOf, valuesOf } from './comparison.js';

const IMAGE = 'plate.zarr/A/1/0';
const node = (type, path, parent = null, state = 'data') => ({ type, path, id: null, parent: parent && { path: parent, id: null }, state });
const asked = {
	id: 'c1',
	question: 'Which threshold finds the nuclei better?',
	image: IMAGE,
	a: { node: `${IMAGE}/labels/trial_a`, note: 'threshold 0.3' },
	b: { node: `${IMAGE}/labels/trial_b`, note: 'threshold 0.7' },
	author: { kind: 'agent', name: 'Claude' },
	state: 'open',
	choice: null
};

test('the address of the comparisons: the workspace, on one comparison or on the history', () => {
	assert.equal(compareAddress('screen'), '/projects/screen?show=history');
	assert.equal(compareAddress('screen', 'c3'), '/projects/screen?show=comparison&comparison=c3');
	assert.equal(compareAddress('my plate', 'c3'), '/projects/my%20plate?show=comparison&comparison=c3');
});

test('the name of a label for the viewer: in the folder labels of its image', () => {
	assert.equal(labelName(IMAGE, `${IMAGE}/labels/nuclei`), 'nuclei');
	assert.equal(labelName(IMAGE, `${IMAGE}/masks/nuclei`), null);
	assert.equal(labelName(IMAGE, `${IMAGE}/labels/deep/nuclei`), null);
	assert.equal(labelName(IMAGE, 'plate.zarr/A/2/0/labels/nuclei'), null);
});

test('the two sides of a comparison', () => {
	const [a, b] = sidesOf(asked);
	assert.deepEqual(a, { key: 'a', letter: 'A', node: `${IMAGE}/labels/trial_a`, note: 'threshold 0.3', label: 'trial_a', name: 'trial_a', kept: false });
	assert.deepEqual([b.key, b.letter, b.label, b.note, b.kept], ['b', 'B', 'trial_b', 'threshold 0.7', false]);
	assert.equal(keptLetter(asked), null);
	// The choice of the person.
	const chosen = { ...asked, state: 'chosen', choice: 'b' };
	assert.deepEqual(
		sidesOf(chosen).map((side) => side.kept),
		[false, true]
	);
	assert.equal(keptLetter(chosen), 'B');
	// A label at a place where the viewer does not find it: no label to turn on, and its folder as a name.
	const [other] = sidesOf({ ...asked, a: { node: `${IMAGE}/masks/cells` } });
	assert.deepEqual([other.label, other.name, other.note], [null, 'cells', '']);
});

test('what a person can compare: the images with two labels or more', () => {
	const nodes = [
		node('plate', 'plate.zarr', '.'),
		node('image', 'plate.zarr/A/10/0', 'plate.zarr/A/10'),
		node('label', 'plate.zarr/A/10/0/labels/b', 'plate.zarr/A/10/0'),
		node('label', 'plate.zarr/A/10/0/labels/a', 'plate.zarr/A/10/0'),
		node('image', 'plate.zarr/A/2/0', 'plate.zarr/A/2'),
		node('label', 'plate.zarr/A/2/0/labels/nuclei', 'plate.zarr/A/2/0'),
		node('label', 'plate.zarr/A/2/0/labels/cells', 'plate.zarr/A/2/0'),
		node('label', 'plate.zarr/A/2/0/labels/gone', 'plate.zarr/A/2/0', 'no_data'),
		node('table', 'plate.zarr/A/2/0/tables/nuclei', 'plate.zarr/A/2/0'),
		// One label only; two, but one at a place that the viewer does not find; no data.
		node('image', 'plate.zarr/A/3/0', 'plate.zarr/A/3'),
		node('label', 'plate.zarr/A/3/0/labels/nuclei', 'plate.zarr/A/3/0'),
		node('image', 'plate.zarr/A/4/0', 'plate.zarr/A/4'),
		node('label', 'plate.zarr/A/4/0/labels/nuclei', 'plate.zarr/A/4/0'),
		node('label', 'plate.zarr/A/4/0/masks/cells', 'plate.zarr/A/4/0'),
		node('image', 'plate.zarr/A/5/0', 'plate.zarr/A/5', 'no_data'),
		node('label', 'plate.zarr/A/5/0/labels/a', 'plate.zarr/A/5/0'),
		node('label', 'plate.zarr/A/5/0/labels/b', 'plate.zarr/A/5/0')
	];
	assert.deepEqual(comparable(nodes), [
		{
			image: 'plate.zarr/A/2/0',
			labels: [
				{ path: 'plate.zarr/A/2/0/labels/cells', name: 'cells' },
				{ path: 'plate.zarr/A/2/0/labels/nuclei', name: 'nuclei' }
			]
		},
		{
			image: 'plate.zarr/A/10/0',
			labels: [
				{ path: 'plate.zarr/A/10/0/labels/a', name: 'a' },
				{ path: 'plate.zarr/A/10/0/labels/b', name: 'b' }
			]
		}
	]);
	assert.deepEqual(comparable([]), []);
});

test('the request of a new comparison, when the form says one', () => {
	const form = { question: '  Which one?  ', image: IMAGE, a: `${IMAGE}/labels/a`, b: `${IMAGE}/labels/b` };
	assert.deepEqual(request(form), {
		question: 'Which one?',
		image: IMAGE,
		a: { node: `${IMAGE}/labels/a`, note: '' },
		b: { node: `${IMAGE}/labels/b`, note: '' }
	});
	assert.equal(request({ ...form, b: form.a }), null); // the same label twice
	assert.equal(request({ ...form, question: '   ' }), null);
	assert.equal(request({ ...form, image: null }), null);
	assert.equal(request({ ...form, b: null }), null);
});

test('the state of a comparison: waiting, or the side that the person kept', () => {
	assert.deepEqual(stateOf(asked), { kind: 'waiting', letter: null });
	assert.deepEqual(stateOf({ ...asked, state: 'chosen', choice: 'b' }), { kind: 'kept', letter: 'B' });
});

const SEGMENT = { package: 'example-tasks', name: 'segment', version: '1.0.0' };
const step = (id, parameters, more = {}) => ({ id, name: id[0].toUpperCase() + id.slice(1), task: SEGMENT, parameters, ...more });
const workflow = (...steps) => ({ scans: [], steps });

test('the run and the step that made a side, from the record of its node', () => {
	const steps = [step('convert', {}, { task: { package: 'p', name: 'convert', version: '1' } }), step('segment', {})];
	assert.deepEqual(madeOf({ owner: 'segment', job_mark: { run: 'r1', job: 'j1' } }, steps), { run: 'r1', step: 'segment' });
	// A node with no owner: the step of its task, when one step has it.
	assert.deepEqual(madeOf({ job_mark: { run: 'r1' }, provenance: { task: SEGMENT } }, steps), { run: 'r1', step: 'segment' });
	// A label that a person brought, a node that a scan found, no node.
	assert.deepEqual(madeOf({ owner: null }, steps), { run: null, step: null });
	assert.deepEqual(madeOf({ job_mark: { run: 'p1' }, provenance: { scan: 'raw' } }, steps), { run: null, step: null });
	assert.deepEqual(madeOf(undefined, steps), { run: null, step: null });
});

test('what differs between A and B: the parameters of the workflows of the two runs', () => {
	const before = workflow(step('convert', { level: 0 }), step('segment', { threshold: 1200, label_name: 'nuclei' }));
	const after = workflow(step('convert', { level: 0 }), step('segment', { threshold: 1000, label_name: 'nuclei' }));
	const sides = [
		{ letter: 'A', run: 'r13', step: 'segment', workflow: before },
		{ letter: 'B', run: 'r14', step: 'segment', workflow: after }
	];
	const found = differs(sides);
	assert.equal(found.state, 'ready');
	assert.deepEqual(found.rows, [{ steps: [{ id: 'segment', name: 'Segment', index: 1 }], parameter: 'threshold', a: '1200', b: '1000' }]);
	assert.equal(found.more, 0);
	assert.equal(found.sameRun, false);
	assert.deepEqual(valuesOf(found.rows, 'a', 'segment'), [{ parameter: 'threshold', value: '1200' }]);
	assert.deepEqual(valuesOf(found.rows, 'b', 'segment'), [{ parameter: 'threshold', value: '1000' }]);

	// What is not a parameter counts as more: a step that B added, an input.
	const more = workflow(step('convert', { level: 1 }), step('segment', { threshold: 1000, label_name: 'nuclei' }, { temporary: true }), step('measure', {}));
	const other = differs([sides[0], { ...sides[1], workflow: more }]);
	assert.deepEqual(
		other.rows.map((row) => [row.steps[0].id, row.parameter, row.a, row.b]),
		[
			['convert', 'level', '0', '1'],
			['segment', 'threshold', '1200', '1000']
		]
	);
	assert.equal(other.more, 2);
});

test('what differs when two steps of one run made A and B: the parameters of the two steps', () => {
	const both = workflow(step('segment', { threshold: 1 }), step('trial_a', { label_name: 'trial_a', threshold: 0.3 }), step('trial_b', { label_name: 'trial_b', threshold: 0.7 }));
	const found = differs([
		{ letter: 'A', run: 'r1', step: 'trial_a', workflow: both },
		{ letter: 'B', run: 'r1', step: 'trial_b', workflow: both }
	]);
	assert.equal(found.state, 'ready');
	assert.equal(found.sameRun, true);
	assert.equal(found.more, 0);
	assert.deepEqual(
		found.rows.map((row) => [row.steps.map((one) => one.id), row.parameter, row.a, row.b]),
		[
			[['trial_a', 'trial_b'], 'label_name', 'trial_a', 'trial_b'],
			[['trial_a', 'trial_b'], 'threshold', '0.3', '0.7']
		]
	);
	assert.deepEqual(found.rows[0].steps.map((one) => one.index), [1, 2]);
});

test('what differs: a side that no run made says so, and a workflow that is not read waits', () => {
	const flow = workflow(step('segment', { threshold: 1 }));
	assert.deepEqual(differs([{ letter: 'A', run: null }, { letter: 'B', run: 'r1', workflow: flow }]), {
		state: 'no-run',
		missing: ['A'],
		rows: [],
		more: 0,
		sameRun: false
	});
	assert.deepEqual(differs([{ letter: 'A', run: null }, { letter: 'B', run: null }]).missing, ['A', 'B']);
	assert.equal(differs([{ letter: 'A', run: 'r1', workflow: flow }, { letter: 'B', run: 'r2', workflow: null }]).state, 'reading');
	// A workflow that the page could not read: the box says so.
	const unread = differs([{ letter: 'A', run: 'r1', workflow: false }, { letter: 'B', run: 'r2', workflow: null }]);
	assert.deepEqual([unread.state, unread.missing, unread.rows], ['unread', ['A'], []]);
	// The same workflow: no row.
	const same = differs([{ letter: 'A', run: 'r1', step: 'segment', workflow: flow }, { letter: 'B', run: 'r2', step: 'segment', workflow: flow }]);
	assert.deepEqual([same.state, same.rows, same.more], ['ready', [], 0]);
});

test('the values of the head of a side: one for each parameter, the row of its own step first', () => {
	const rows = [
		{ steps: [{ id: 'trial_a' }, { id: 'trial_b' }], parameter: 'threshold', a: '0.3', b: '0.7' },
		{ steps: [{ id: 'convert' }], parameter: 'level', a: '0', b: '1' },
		{ steps: [{ id: 'segment' }], parameter: 'threshold', a: '1', b: '2' }
	];
	// Two steps differ on the same parameter: one value of it, of the step of the side.
	assert.deepEqual(valuesOf(rows, 'a', 'segment'), [
		{ parameter: 'threshold', value: '1' },
		{ parameter: 'level', value: '0' }
	]);
	assert.deepEqual(valuesOf(rows, 'b', 'trial_b'), [
		{ parameter: 'threshold', value: '0.7' },
		{ parameter: 'level', value: '1' }
	]);
	assert.deepEqual(valuesOf(rows, 'a', null, 1), [{ parameter: 'threshold', value: '0.3' }]);
	assert.deepEqual(valuesOf([], 'a', 'segment'), []);
});
