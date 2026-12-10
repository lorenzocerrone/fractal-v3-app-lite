import assert from 'node:assert/strict';
import { test } from 'node:test';
import { limit } from './limit.js';

test('no more tasks run at once than the limit, and each one runs', async () => {
	const run = limit(3);
	let now = 0;
	let most = 0;
	const done = await Promise.all(
		Array.from({ length: 20 }, (_, i) =>
			run(async () => {
				now++;
				most = Math.max(most, now);
				await new Promise((resolve) => setTimeout(resolve, (i * 7) % 5));
				now--;
				return i;
			})
		)
	);
	assert.equal(most, 3);
	assert.deepEqual(done, Array.from({ length: 20 }, (_, i) => i));
});

test('a task that fails frees its place', async () => {
	const run = limit(1);
	await assert.rejects(run(async () => Promise.reject(new Error('no'))));
	assert.equal(await run(async () => 'next'), 'next');
});
