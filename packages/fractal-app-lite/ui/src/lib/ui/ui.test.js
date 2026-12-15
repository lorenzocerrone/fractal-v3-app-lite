// Run with `node --test` (pixi run -e app ui-unit).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { STATES, isState, stateColours } from './states.js';
import { PALETTE, STEP_COLOURS, pickVariable, picksStyle, scanColour, stepColour, stepColourOf } from './steps.js';
import { ICON_TYPES, iconOf, iconType } from './icons.js';

const css = readFileSync(new URL('../../app.css', import.meta.url), 'utf8');
const defined = (name) => new RegExp(`--${name}:\\s*#[0-9a-f]{6};`).test(css);
const value = (name) => css.match(new RegExp(`--${name}:\\s*(#[0-9a-f]{6});`))?.[1];

test('every state has its two colours in app.css', () => {
	for (const state of STATES) {
		assert.ok(defined(`state-${state}`), state);
		assert.ok(defined(`state-${state}-soft`), `${state}-soft`);
	}
});

test('the states take the colours of the look: one colour may say several states', () => {
	assert.equal(value('state-exists'), value('ok'));
	for (const state of ['new', 'rerun', 'running']) {
		assert.equal(value(`state-${state}`), value('accent'), state);
		assert.equal(value(`state-${state}-soft`), value('accent-soft'), `${state}-soft`);
	}
	assert.equal(value('state-queued'), value('muted'));
	assert.equal(value('state-deleted'), value('muted'));
	assert.equal(value('state-blocked'), value('warn'));
	assert.equal(value('state-failed'), value('refuse'));
});

test('the look has its new names, and violet is the agent only', () => {
	for (const name of ['edge', 'band', 'agent', 'agent-soft', 'guide', 'centre']) assert.ok(defined(name), name);
	assert.notEqual(value('offer'), value('agent'));
});

test('the colours of a state, and grey for a name that is not one', () => {
	assert.ok(isState('rerun'));
	assert.ok(!isState('re-runs'));
	assert.deepEqual(stateColours('failed'), { strong: 'var(--state-failed)', soft: 'var(--state-failed-soft)' });
	assert.deepEqual(stateColours('closed'), { strong: 'var(--muted)', soft: 'var(--page)' });
});

test('a step has the colour of its place, again after the seventh', () => {
	assert.equal(STEP_COLOURS, 7);
	for (let at = 1; at <= STEP_COLOURS; at++) assert.ok(defined(`step-${at}`), `step-${at}`);
	assert.ok(!css.includes('--step-8'));
	assert.equal(stepColour(0), 'var(--step-1)');
	assert.equal(stepColour(6), 'var(--step-7)');
	assert.equal(stepColour(7), 'var(--step-1)');
	assert.equal(stepColour(-1), 'var(--step-1)');
	const workflow = { steps: [{ id: 'convert' }, { id: 'nuclei' }] };
	assert.equal(stepColourOf(workflow, 'nuclei'), 'var(--pick-nuclei, var(--step-2))');
	assert.equal(stepColourOf(workflow, 'gone'), 'var(--muted)');
	assert.equal(stepColourOf(null, 'nuclei'), 'var(--muted)');
});

test('a pick of a person comes before the colour by the order, for a step and for a scan', () => {
	assert.equal(stepColour(1, 'nuclei'), 'var(--pick-nuclei, var(--step-2))');
	const workflow = { steps: [{ id: 'convert' }, { id: 'nuclei' }] };
	assert.equal(stepColourOf(workflow, 'nuclei'), 'var(--pick-nuclei, var(--step-2))');
	assert.equal(scanColour('convert_init'), 'var(--pick-convert_5finit, var(--offer))');
	assert.equal(scanColour(), 'var(--offer)');
	// A letter that a name of CSS cannot have is its code: two ids never share a name.
	assert.equal(pickVariable('a b'), '--pick-a_20b');
	assert.notEqual(pickVariable('a_b'), pickVariable('a b'));
	// The style of the document: one variable for each pick of the palette.
	for (const name of PALETTE) assert.ok(css.includes(`--palette-${name}:`), name);
	assert.equal(picksStyle({ nuclei: 'ochre', convert: 'no-such' }), ':root { --pick-nuclei: var(--palette-ochre); }');
	assert.equal(picksStyle({}), '');
});

test('each type of node has an icon; any other type, the diamond', () => {
	for (const type of ['plate', 'well', 'image', 'label', 'table']) {
		assert.ok(ICON_TYPES.includes(type), type);
		assert.ok(iconOf(type).length > 0);
	}
	assert.equal(iconType('roi_table'), 'other');
	assert.equal(iconType('other'), 'other');
	assert.equal(iconOf('roi_table'), iconOf('other'));
});
