// Run with `node --test` (pixi run -e app ui-unit).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { comparable, compareAddress, keptLetter, labelName, request, sidesOf } from './comparison.js';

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

test('the address of the page: the list of a dataset, or one comparison', () => {
	assert.equal(compareAddress('screen'), '/compare/screen');
	assert.equal(compareAddress('screen', 'c3'), '/compare/screen?id=c3');
	assert.equal(compareAddress('my plate', 'c3'), '/compare/my%20plate?id=c3');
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
