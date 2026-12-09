// Run with `node --test` (pixi run -e app ui-unit).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaults, uniqueId, guess, newStep, newScan } from './newStep.js';

const TASKS = {
	convert_init: { name: 'convert_init', outputs: { unit: { type: 'auxiliary' } }, parameters: {} },
	convert: {
		name: 'convert',
		primary: { name: 'unit', accepts: { type: 'auxiliary' } },
		outputs: { image: { type: 'image' } }
	},
	segment: {
		name: 'segment_nuclei',
		primary: { name: 'image', accepts: { type: 'image' } },
		outputs: { label: { type: 'label', role: 'label' } },
		parameters: {
			required: ['label_name', 'threshold'],
			properties: { label_name: { type: 'string' }, threshold: { type: 'number' }, sigma: { type: 'number', default: 1 } }
		}
	},
	measure: { name: 'measure', primary: { name: 'label', accepts: { type: 'label', role: 'label' } }, outputs: {} }
};
const taskOf = (ref) => TASKS[ref.name] ?? null;
const ref = (name) => ({ package: 'p', name, version: '1' });
const draft = () => ({
	scans: [{ id: 'convert_init', task: ref('convert_init'), parameters: {} }],
	steps: [
		{ id: 'convert', task: ref('convert'), primary: { from: [] } },
		{ id: 'segment', task: ref('segment'), primary: { from: [] } }
	]
});

test('a value for each required parameter, and the default of the others', () => {
	assert.deepEqual(defaults(TASKS.segment.parameters), { label_name: 'label', threshold: 0, sigma: 1 });
	assert.deepEqual(defaults(undefined), {});
});

test('an id that no scan and no step has', () => {
	assert.equal(uniqueId('convert', ['convert', 'convert_2']), 'convert_3');
	assert.equal(uniqueId('measure', ['convert']), 'measure');
});

test('the primary input of a new step is the nearest earlier output of its type', () => {
	assert.deepEqual(guess(draft(), TASKS.segment, 2, taskOf), [{ step: 'convert', output: 'image' }]);
	// Before the step that makes it, no step fits; a scan does for the converter.
	assert.deepEqual(guess(draft(), TASKS.segment, 0, taskOf), []);
	assert.deepEqual(guess(draft(), TASKS.convert, 0, taskOf), [{ scan: 'convert_init', output: 'unit' }]);
	// The role counts when the task names one.
	assert.deepEqual(guess(draft(), TASKS.measure, 2, taskOf), [{ step: 'segment', output: 'label' }]);
});

test('a new step and a new scan', () => {
	const step = newStep(draft(), { ref: ref('segment'), task: TASKS.segment }, 2, taskOf);
	assert.deepEqual(step, {
		id: 'segment_nuclei',
		name: 'Segment nuclei',
		task: ref('segment'),
		parameters: { label_name: 'label', threshold: 0, sigma: 1 },
		primary: { from: [{ step: 'convert', output: 'image' }] }
	});
	const scan = newScan(draft(), { ref: ref('convert_init'), task: TASKS.convert_init });
	assert.equal(scan.id, 'convert_init_2');
});
