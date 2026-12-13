// Run with `node --test` (pixi run -e app ui-unit).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { agentRuns, agentOf, agentOfNode } from './nodeAuthors.js';

const RUNS = [
	{ run: 'r3', number: 3, author: { kind: 'agent', name: 'Claude' } },
	{ run: 'r2', number: 2, author: { kind: 'person' } },
	{ run: 'r1', number: 1, author: { kind: 'agent', name: '' } },
	{ run: 'r0', number: 0 }
];

test('the runs of an agent, by their id, with its name', () => {
	const agents = agentRuns(RUNS);
	assert.deepEqual([...agents.keys()], ['r3', 'r1']);
	assert.equal(agents.get('r3'), 'Claude');
	// An agent with no name is still an agent.
	assert.ok(agents.get('r1'));
	assert.equal(agentRuns(null).size, 0);
});

test('the agent of a node: the one whose run made it, else null', () => {
	const agents = agentRuns(RUNS);
	assert.equal(agentOf({ path: 'a', job_mark: { run: 'r3', job: 'j' } }, agents), 'Claude');
	// A run of a person, a run that the page does not hold, a probe of a scan.
	assert.equal(agentOf({ path: 'a', job_mark: { run: 'r2', job: 'j' } }, agents), null);
	assert.equal(agentOf({ path: 'a', job_mark: { run: 'r9', job: 'j' } }, agents), null);
	// A node with no job, and a node that the next run creates.
	assert.equal(agentOf({ path: 'a' }, agents), null);
	assert.equal(agentOf({ path: 'a', ghost: true, job_mark: { run: 'r3', job: 'j' } }, agents), null);
	assert.equal(agentOf(null, agents), null);
});

test('the agent of a node in its view: a run that the page does not hold is read in the runs of the node', () => {
	const node = { path: 'a', job_mark: { run: 'r7', job: 'j7' } };
	// The page holds the newest runs only; the server names the older run, with its author.
	const answer = { step: 'segment', runs: [{ run: 'r7', number: 7, author: { kind: 'agent', name: 'Claude' }, jobs: [] }] };
	assert.equal(agentOfNode(node, RUNS, null), null);
	assert.equal(agentOfNode(node, RUNS, answer), 'Claude');
	// A run of a person, in the answer: no mark.
	const person = { runs: [{ run: 'r7', number: 7, author: { kind: 'person' }, jobs: [] }] };
	assert.equal(agentOfNode(node, RUNS, person), null);
	// The run that the page holds says it too.
	assert.equal(agentOfNode({ path: 'a', job_mark: { run: 'r3', job: 'j' } }, RUNS, null), 'Claude');
});
