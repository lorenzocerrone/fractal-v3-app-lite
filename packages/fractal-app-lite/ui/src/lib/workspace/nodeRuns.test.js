// Run with `node --test` (pixi run -e app ui-unit).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runsQuery, runsSignature, jobsOf, runRows, renameOf } from './nodeRuns.js';

const NODE = { path: 'plate.zarr/A/1/0/labels/nuclei', id: null, job_mark: { run: 'r2', job: 'j2' } };

// The answer of S3 after three runs: the second made the node, the third failed on it.
const ANSWER = {
	step: 'segment',
	in_workflow: true,
	other_ids: [],
	runs: [
		{ run: 'r3', number: 3, state: 'incomplete', started: 's3', ended: 'e3', jobs: [{ job: 'j3', state: 'failed', started: 'js3', ended: 'je3' }] },
		{ run: 'r2', number: 2, state: 'complete', started: 's2', ended: 'e2', jobs: [{ job: 'j2', state: 'done', started: 'js2', ended: null }] },
		{ run: 'r1', number: 1, state: 'complete', started: 's1', ended: null, jobs: [{ job: 'j1', state: 'done' }] }
	]
};

test('the query of a node: its path, and its id when it has one', () => {
	assert.equal(runsQuery(NODE), '?path=plate.zarr%2FA%2F1%2F0%2Flabels%2Fnuclei');
	assert.equal(runsQuery({ path: 'a b', id: 'x' }), '?path=a+b&id=x');
});

test('a run that starts or ends changes the signature, and so does a job that ends in a run that goes on', () => {
	const runs = [{ run: 'r1', state: 'active', counts: [{ step: 'segment', done: 1, failed: 0, waiting: 2 }] }];
	const same = runsSignature(runs);
	assert.equal(same, runsSignature([{ ...runs[0], done: 5 }]));
	assert.notEqual(same, runsSignature([{ run: 'r1', state: 'complete' }]));
	assert.notEqual(same, runsSignature([{ run: 'r2', state: 'active' }, ...runs]));
	assert.notEqual(same, runsSignature([{ ...runs[0], counts: [{ step: 'segment', done: 1, failed: 1, waiting: 1 }] }]));
	// The counts of a run that ended do not count.
	assert.equal(runsSignature([{ run: 'r1', state: 'complete', counts: [] }]), runsSignature([{ run: 'r1', state: 'complete', counts: [{ done: 3 }] }]));
	// A job of the node in the run that the page holds; another job does not count.
	const known = jobsOf(ANSWER);
	const jobs = [{ job: 'j3', state: 'running' }, { job: 'other', state: 'running' }];
	assert.notEqual(runsSignature(runs, jobs, known), runsSignature(runs, [{ job: 'j3', state: 'failed' }], known));
	assert.equal(runsSignature(runs, jobs, known), runsSignature(runs, [jobs[0], { job: 'other', state: 'done' }], known));
	assert.equal(runsSignature(undefined), '');
});

test('the jobs of an answer', () => {
	assert.deepEqual([...jobsOf(ANSWER)], ['j3', 'j2', 'j1']);
	assert.equal(jobsOf(null).size, 0);
});

test('the rows: every run of the answer, the newest first, with the state and the time of its job', () => {
	const rows = runRows(ANSWER, NODE);
	assert.deepEqual(
		rows.map((one) => [one.number, one.state, one.made, one.at]),
		[
			[3, 'failed', false, 'je3'],
			[2, 'done', true, 'js2'],
			[1, 'done', false, 's1']
		]
	);
	// Two jobs in one run: the one that made the node, else the last.
	const two = { runs: [{ run: 'r2', number: 2, jobs: [{ job: 'j2', state: 'done' }, { job: 'jx', state: 'failed' }] }] };
	assert.equal(runRows(two, NODE)[0].state, 'done');
	assert.equal(runRows(two, { ...NODE, job_mark: null })[0].state, 'failed');
});

test('with no answer, or no run in it, the run of the page that made the node', () => {
	const last = { run: 'r2', number: 2, started: 's2', ended: 'e2', state: 'complete' };
	assert.deepEqual(runRows(null, NODE, last), [{ run: 'r2', number: 2, at: 'e2', state: null, job: 'j2', made: true }]);
	assert.deepEqual(runRows({ runs: [] }, NODE, last).length, 1);
	assert.deepEqual(runRows(null, NODE), []);
});

test('a rename: a step that the workflow no longer has, and the runs under another id', () => {
	assert.equal(renameOf(null), null);
	assert.equal(renameOf(ANSWER), null);
	assert.equal(renameOf({ step: null, in_workflow: null, other_ids: [] }), null);
	assert.deepEqual(renameOf({ ...ANSWER, in_workflow: false }), { gone: 'segment', others: [] });
	const other_ids = [
		{ run: 'r2', number: 2, step: 'segment' },
		{ run: 'r1', number: 1, step: 'segment' },
		{ run: 'r0', number: 0, step: 'seg' }
	];
	assert.deepEqual(renameOf({ ...ANSWER, step: 'nuclei', other_ids }), {
		gone: null,
		others: [
			{ step: 'segment', runs: [{ run: 'r2', number: 2 }, { run: 'r1', number: 1 }] },
			{ step: 'seg', runs: [{ run: 'r0', number: 0 }] }
		]
	});
});
