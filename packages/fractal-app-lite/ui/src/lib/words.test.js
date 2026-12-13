// Run with `node --test` (pixi run -e app ui-unit).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STATES, STEP_COUNTS, SCAN, DEMOS, counted, countsOf, where } from './words.js';
import * as runs from './run/words.js';

test('each state has a label, a word, a tone and a title', () => {
	for (const [key, state] of Object.entries(STATES)) {
		for (const part of ['label', 'word', 'title']) assert.ok(state[part], `${key}.${part}`);
		assert.equal(typeof state.tone, 'string', `${key}.tone`);
		assert.equal(state.label[0], state.label[0].toUpperCase(), `${key}: a label starts with a capital`);
	}
});

test('each state has a colour of the scale of lib/ui/states.js, or none of it', () => {
	const SCALE = ['exists', 'new', 'rerun', 'queued', 'running', 'blocked', 'failed', 'deleted'];
	for (const [key, state] of Object.entries(STATES)) {
		assert.ok(state.scale === null || SCALE.includes(state.scale), `${key}.scale`);
	}
	// A state of the scale has its own colour; the others borrow one.
	for (const key of SCALE) assert.equal(STATES[key].scale, key);
	assert.equal(STATES.current.scale, 'exists');
	assert.equal(STATES.refused.scale, 'failed');
});

test('the words of the states are the ones of the glossary', () => {
	assert.equal(STATES.queued.word, 'queued');
	assert.equal(STATES.current.label, 'Up to date');
	assert.equal(STATES.rerun.label, 'Re-runs');
	assert.equal(SCAN.scanned.label, 'Scanned');
	assert.equal(SCAN.unscanned.label, 'Not scanned');
});

test('a count says its number and the word of its state', () => {
	assert.equal(counted(4, 'queued'), '4 queued');
	assert.equal(counted(6, 'rerun'), '6 re-run');
	assert.equal(counted(1, 'unknown'), '1 unknown');
});

test('the counts of a step name a state each, and the jobs to run say so', () => {
	assert.deepEqual(
		STEP_COUNTS.map((one) => one.key),
		['jobs', 'waiting', 'exist', 'blocked', 'refused']
	);
	for (const one of STEP_COUNTS) assert.ok(STATES[one.state], one.state);
	assert.equal(STEP_COUNTS[0].state, 'torun');
	assert.equal(STEP_COUNTS[0].word, 'to run');
	assert.equal(STEP_COUNTS[1].word, 'queued');
	assert.deepEqual(
		countsOf('jobs', 'exist', 'waiting').map((one) => one.state),
		['torun', 'exists', 'queued']
	);
});

test('the words of the runs are the same functions, from the old place too', () => {
	assert.equal(runs.where, where);
	assert.equal(runs.where({ path: 'a', id: 'x' }), 'a · x');
	assert.equal(runs.seconds('2026-01-01T00:00:00Z', '2026-01-01T00:00:01.5Z'), '1.5 s');
});

test('a demo project with missing packages says how to install them', () => {
	assert.equal(
		DEMOS.missing(['cellvoyager-converter', 'basic-analysis-tasks']),
		'Needs cellvoyager-converter and basic-analysis-tasks: install with pixi install -e cellvoyager-converter -e basic-analysis-tasks'
	);
	assert.equal(DEMOS.uses(['example-tasks']), 'Uses the task packages example-tasks');
});
