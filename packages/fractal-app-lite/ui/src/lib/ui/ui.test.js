// Run with `node --test` (pixi run -e app ui-unit).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { STATES, isState, stateColours } from './states.js';
import { STEP_COLOURS, stepColour, stepColourOf } from './steps.js';
import { ICON_TYPES, iconOf, iconType } from './icons.js';

const css = readFileSync(new URL('../../app.css', import.meta.url), 'utf8');
const defined = (name) => new RegExp(`--${name}:\\s*#[0-9a-f]{6};`).test(css);

test('every state has its two colours in app.css', () => {
	for (const state of STATES) {
		assert.ok(defined(`state-${state}`), state);
		assert.ok(defined(`state-${state}-soft`), `${state}-soft`);
	}
});

test('the colours of a state, and grey for a name that is not one', () => {
	assert.ok(isState('rerun'));
	assert.ok(!isState('re-runs'));
	assert.deepEqual(stateColours('failed'), { strong: 'var(--state-failed)', soft: 'var(--state-failed-soft)' });
	assert.deepEqual(stateColours('closed'), { strong: 'var(--muted)', soft: 'var(--page)' });
});

test('a step has the colour of its place, again after the eighth', () => {
	for (let at = 1; at <= STEP_COLOURS; at++) assert.ok(defined(`step-${at}`), `step-${at}`);
	assert.equal(stepColour(0), 'var(--step-1)');
	assert.equal(stepColour(7), 'var(--step-8)');
	assert.equal(stepColour(8), 'var(--step-1)');
	assert.equal(stepColour(-1), 'var(--step-1)');
	const workflow = { steps: [{ id: 'convert' }, { id: 'nuclei' }] };
	assert.equal(stepColourOf(workflow, 'nuclei'), 'var(--step-2)');
	assert.equal(stepColourOf(workflow, 'gone'), 'var(--muted)');
	assert.equal(stepColourOf(null, 'nuclei'), 'var(--muted)');
});

test('each type of node has an icon and a colour; any other type, the diamond', () => {
	for (const type of ['plate', 'well', 'image', 'label', 'table']) {
		assert.ok(ICON_TYPES.includes(type), type);
		assert.ok(defined(`type-${type}`), `type-${type}`);
		assert.ok(iconOf(type).length > 0);
	}
	assert.equal(iconType('roi_table'), 'other');
	assert.equal(iconType('other'), 'other');
	assert.equal(iconOf('roi_table'), iconOf('other'));
});
