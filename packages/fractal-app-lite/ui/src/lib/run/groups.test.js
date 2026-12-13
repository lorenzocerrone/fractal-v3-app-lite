import { test } from 'node:test';
import assert from 'node:assert/strict';
import { failedGroups, messageOf } from './groups.js';

const job = (id, state, error = null) => ({ job: id, state, error });

test('the message of a job is the last line of its error', () => {
	assert.equal(messageOf(job('a', 'failed', 'Traceback\n  File "x.py"\nValueError: no channel DAPI\n')), 'ValueError: no channel DAPI');
	assert.equal(messageOf(job('b', 'failed')), '');
});

test('the failed jobs only, in groups by their message, the largest first', () => {
	const groups = failedGroups([
		job('a', 'failed', 'Traceback\nOSError: no file'),
		job('b', 'done'),
		job('c', 'failed', 'ValueError: no channel'),
		job('d', 'failed', 'Other trace\nValueError: no channel'),
		job('e', 'running')
	]);
	assert.deepEqual(
		groups.map((one) => [one.message, one.jobs.map((each) => each.job)]),
		[
			['ValueError: no channel', ['c', 'd']],
			['OSError: no file', ['a']]
		]
	);
});

test('groups of one size keep the order of their first job; no message is a group too', () => {
	const groups = failedGroups([job('a', 'failed', 'B'), job('b', 'failed'), job('c', 'failed', 'A')]);
	assert.deepEqual(
		groups.map((one) => one.message),
		['B', '', 'A']
	);
});

test('no failed job, no group', () => {
	assert.deepEqual(failedGroups([job('a', 'done')]), []);
});
