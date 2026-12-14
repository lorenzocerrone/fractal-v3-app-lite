// Run with `node --test` (pixi run -e app ui-unit).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { doingOf } from './handsOff.js';

const last = { text: 'saved the version “Before”', time: '2026-12-14T17:39:00Z' };
const when = (time) => (time ? '17:39' : '');

test('the button says the last action and when, with "Hands off" off', () => {
	assert.deepEqual(doingOf({ last, when }), { state: 'done', text: 'saved the version “Before” · 17:39' });
	assert.deepEqual(doingOf({ last: { text: 'asked you to compare', time: null }, when }), { state: 'done', text: 'asked you to compare' });
	assert.deepEqual(doingOf(), { state: 'done', text: '' });
});

test('"Hands off" takes the place of the last action', () => {
	assert.deepEqual(doingOf({ last, when, handsOff: true }), { state: 'hands-off', text: 'hands off' });
	// With no action that the page knows: the button still says it.
	assert.deepEqual(doingOf({ handsOff: true }), { state: 'hands-off', text: 'hands off' });
});

test('what the agent does now wins over "Hands off": a run that goes on is not stopped', () => {
	const running = { kind: 'running', text: 'run 14 goes on' };
	const waiting = { kind: 'waiting', text: 'waits for your choice' };
	assert.deepEqual(doingOf({ now: running, last, when, handsOff: true }), { state: 'running', text: 'run 14 goes on' });
	assert.deepEqual(doingOf({ now: waiting, handsOff: true }), { state: 'waiting', text: 'waits for your choice' });
});
