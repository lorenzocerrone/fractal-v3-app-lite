// Run with `node --test` (pixi run -e app ui-unit).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newsOf } from './said.js';

const line = (id, action, text) => ({ id, action, author: 'Claude', text });

test('the status region says the newest action of an agent, one time', () => {
	const lines = [line(1, 'write', 'added the step Trial'), line(2, 'preview', 'previewed: 2 jobs, nothing blocked')];
	assert.deepEqual(newsOf([], 0), { text: '', last: 0 });
	assert.deepEqual(newsOf(lines, 0), { text: 'Claude previewed: 2 jobs, nothing blocked', last: 2 });
	assert.deepEqual(newsOf(lines, 2), { text: '', last: 2 });
	assert.deepEqual(newsOf(lines, 1).last, 2);
});

test('a run and a comparison are said by the status line in their own words', () => {
	const lines = [line(1, 'write', 'added the step Trial'), line(2, 'run', 'started run 3'), line(3, 'comparison', 'asks you to compare')];
	assert.deepEqual(newsOf(lines, 0), { text: 'Claude added the step Trial', last: 3 });
	assert.deepEqual(newsOf(lines, 1), { text: '', last: 3 });
});
