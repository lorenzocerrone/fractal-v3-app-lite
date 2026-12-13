// Run with `node --test` (pixi run -e app ui-unit).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { madeBy, inputsOf } from './made.js';

const STEPS = [
	{ id: 'convert', task: { package: 'example-tasks', name: 'convert' } },
	{ id: 'segment', task: { package: 'example-tasks', name: 'segment' } },
	{ id: 'segment-2', task: { package: 'example-tasks', name: 'segment' } },
	{ id: 'measure', task: { package: 'example-tasks', name: 'measure' } }
];

test('the step that made a node: its owner, else the one step of its task', () => {
	assert.equal(madeBy({ owner: 'measure' }, STEPS), 3);
	assert.equal(madeBy({ owner: null, provenance: { task: { package: 'example-tasks', name: 'convert' } } }, STEPS), 0);
	// Two steps of one task: the task does not tell which.
	assert.equal(madeBy({ provenance: { task: { package: 'example-tasks', name: 'segment' } } }, STEPS), -1);
	assert.equal(madeBy({ owner: 'convert_init' }, STEPS), -1);
	assert.equal(madeBy({}, STEPS), -1);
	assert.equal(madeBy(null), -1);
});

test('the inputs of a node: the primary one, then the others', () => {
	const node = {
		provenance: {
			primary: { name: 'image', path: 'p/0', id: null },
			secondary: { label: { path: 'p/0/labels/nuclei', id: null }, tables: [{ path: 't1' }, { path: 't2' }], none: null }
		}
	};
	assert.deepEqual(
		inputsOf(node).map((one) => [one.name, one.path]),
		[
			['image', 'p/0'],
			['label', 'p/0/labels/nuclei'],
			['tables', 't1'],
			['tables', 't2']
		]
	);
	assert.deepEqual(inputsOf({ provenance: { scan: true } }), []);
	assert.deepEqual(inputsOf({}), []);
});
