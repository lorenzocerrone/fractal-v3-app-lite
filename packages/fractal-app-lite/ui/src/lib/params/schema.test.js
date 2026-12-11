// Run with `node --test` (pixi run -e app ui-unit).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolve, shape, widgetOf, range, limits, broken, unitOf, same, changed } from './schema.js';

// The schema of `threshold_segmentation` of basic-analysis-tasks, as its manifest has it.
const SEGMENTATION = {
	$defs: {
		Channel: {
			additionalProperties: false,
			description: 'One channel of an image.',
			properties: {
				label: { anyOf: [{ type: 'string' }, { type: 'null' }], default: null, title: 'Label' },
				wavelength_id: { anyOf: [{ type: 'string' }, { type: 'null' }], default: null },
				index: { anyOf: [{ minimum: 0, type: 'integer' }, { type: 'null' }], default: null }
			},
			type: 'object'
		}
	},
	properties: {
		label_name: { type: 'string' },
		channel: { $ref: '#/$defs/Channel', default: { label: null, wavelength_id: null, index: 0 } },
		threshold: { anyOf: [{ minimum: 0, type: 'number' }, { type: 'null' }], default: null, description: 'Raw.' },
		min_size: { default: 16, minimum: 0, type: 'integer' },
		connectivity: { default: 1, enum: [1, 2, 3], type: 'integer' }
	},
	required: ['label_name'],
	type: 'object'
};
const P = SEGMENTATION.properties;

test('a $ref is followed, and the default beside it is kept', () => {
	const channel = resolve(P.channel, SEGMENTATION);
	assert.equal(channel.type, 'object');
	assert.deepEqual(channel.default, { label: null, wavelength_id: null, index: 0 });
	assert.equal(channel.description, 'One channel of an image.');
	assert.equal(widgetOf(shape(P.channel, SEGMENTATION)), 'group');
	// A $ref that the root does not hold stays as it is: JSON.
	assert.equal(widgetOf(shape({ $ref: '#/$defs/Nowhere' }, SEGMENTATION)), 'json');
});

test('anyOf [T, null] is the widget of T, with nullable', () => {
	const threshold = shape(P.threshold, SEGMENTATION);
	assert.equal(threshold.type, 'number');
	assert.equal(threshold.nullable, true);
	assert.equal(threshold.default, null);
	assert.equal(threshold.minimum, 0);
	assert.equal(threshold.description, 'Raw.');
	assert.equal(widgetOf(threshold), 'number');
	assert.equal(widgetOf(shape({ type: ['string', 'null'] })), 'string');
	// anyOf of two types that are not null: JSON.
	assert.equal(widgetOf(shape({ anyOf: [{ type: 'string' }, { type: 'number' }] })), 'json');
});

test('the widgets of the real tasks', () => {
	assert.equal(widgetOf(shape(P.label_name)), 'string');
	assert.equal(widgetOf(shape(P.min_size)), 'number');
	assert.equal(widgetOf(shape(P.connectivity)), 'segmented');
	assert.equal(widgetOf({ type: 'integer', minimum: 1, maximum: 10 }), 'slider');
	assert.equal(widgetOf({ type: 'number', exclusiveMinimum: 0, exclusiveMaximum: 1 }), 'slider');
	assert.equal(widgetOf({ type: 'string', enum: ['mip', 'mean', 'min', 'sum'] }), 'segmented');
	assert.equal(widgetOf({ type: 'string', enum: ['a', 'b', 'c', 'd', 'e', 'f'] }), 'select');
	assert.equal(widgetOf({ type: 'boolean' }), 'boolean');
	assert.equal(widgetOf({ type: 'array' }), 'json');
	assert.equal(widgetOf({ type: 'object' }), 'json');
});

test('the range of a slider stays inside exclusive limits', () => {
	assert.deepEqual(range({ type: 'integer', minimum: 1, maximum: 10 }), { min: 1, max: 10, step: 1 });
	assert.deepEqual(range({ type: 'number', exclusiveMinimum: 0, exclusiveMaximum: 1 }), { min: 0.01, max: 0.99, step: 0.01 });
	assert.equal(range({ type: 'number', minimum: 0, maximum: 1000 }).step, 10);
});

test('limits, and the limit that a value breaks', () => {
	assert.equal(limits({ exclusiveMinimum: 0, exclusiveMaximum: 1 }), '> 0 · < 1');
	assert.equal(broken(0, { exclusiveMinimum: 0 }), '> 0');
	assert.equal(broken(0.5, { exclusiveMinimum: 0, exclusiveMaximum: 1 }), '');
	assert.equal(broken(11, { minimum: 1, maximum: 10 }), '≤ 10');
	assert.equal(broken(1.5, { type: 'integer' }), 'a whole number');
	assert.equal(broken('ab', { minLength: 3 }), 'length ≥ 3');
});

test('a unit, when the schema has one', () => {
	assert.equal(unitOf({ unit: 'px' }), 'px');
	assert.equal(unitOf({ 'x-unit': 'µm' }), 'µm');
	assert.equal(unitOf({}), '');
});

test('a value that is not the default is changed', () => {
	assert.equal(changed(undefined, { default: 1 }), false);
	assert.equal(changed(1, { default: 1 }), false);
	assert.equal(changed(2, { default: 1 }), true);
	assert.equal(changed('x', {}), false);
	assert.equal(changed(null, { default: null }), false);
	assert.equal(changed({ index: 0 }, { default: { index: 0 } }), false);
	assert.equal(changed({ label: 'DAPI' }, { default: { label: null, index: 0 } }), true);
	assert.ok(same([1, { a: 2 }], [1, { a: 2 }]));
	assert.ok(!same([1], { 0: 1 }));
});
