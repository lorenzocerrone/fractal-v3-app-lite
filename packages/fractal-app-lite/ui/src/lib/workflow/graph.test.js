// Run with `node --test` (pixi run -e app ui-unit).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { graphShape, drawShape, endShape, runProgress, cardState, cardLines, cardHeight } from './graph.js';
import { graphEdges } from './edges.js';

// A scan, a step that reads it, and a step that reads the image of the first.
const workflow = () => ({
	scans: [{ id: 'scan', task: 'scan' }],
	steps: [
		{ id: 'convert', name: 'Convert', primary: { from: [{ scan: 'scan', output: 'unit' }] }, parameters: { level: 0 } },
		{
			id: 'segment',
			name: 'Segment',
			primary: { from: [{ step: 'convert', output: 'image' }] },
			parameters: { threshold: 1200 }
		}
	]
});
const shapeOf = (one) => graphShape(one, graphEdges(one));

test('the shape of a workflow: its ids and its edges, not its values, names or states', () => {
	const before = workflow();
	const after = workflow();
	after.steps[1].parameters.threshold = 1000;
	after.steps[1].name = 'Segment nuclei';
	after.steps[0].temporary = true;
	assert.equal(shapeOf(after), shapeOf(before));
	assert.deepEqual(JSON.parse(shapeOf(before)), {
		scans: ['scan'],
		steps: ['convert', 'segment'],
		edges: [
			['scan', 'convert'],
			['convert', 'segment']
		]
	});
});

test('the shape changes with a step, an edge, or the order of the steps', () => {
	const before = shapeOf(workflow());
	const more = workflow();
	more.steps.push({ id: 'measure', primary: { from: [{ step: 'segment', output: 'label' }] } });
	assert.notEqual(shapeOf(more), before);
	const other = workflow();
	other.steps[1].primary.from = [{ scan: 'scan', output: 'unit' }];
	assert.notEqual(shapeOf(other), before);
	const turned = workflow();
	turned.steps.reverse();
	assert.notEqual(shapeOf(turned), before);
});

test('a shape is drawn top to bottom, a scan marked as one', () => {
	const drawn = drawShape(shapeOf(workflow()), { width: 100, height: 60, row: 100, margin: 5 });
	const at = Object.fromEntries(drawn.nodes.map((node) => [node.id, node]));
	assert.deepEqual(
		['scan', 'convert', 'segment'].map((id) => at[id].y),
		[5, 105, 205]
	);
	assert.equal(at.scan.scan, true);
	assert.equal(at.convert.scan, false);
	assert.equal(drawn.edges.length, 2);
	assert.deepEqual(drawn.edges[1].end, [at.segment.x + 50, at.segment.y]);
});

test('the end of an edge is the shape of its type, and an arrowhead with no type', () => {
	assert.equal(endShape('image'), 'dot');
	assert.equal(endShape('label'), 'ring');
	assert.equal(endShape('table'), 'square');
	assert.equal(endShape('other'), 'arrow');
	assert.equal(endShape(null), 'arrow');
});

test('the progress of a run: the active run with its jobs, else the last run', () => {
	assert.deepEqual(runProgress([], null), { active: false, steps: {} });
	const last = { run: 3, state: 'complete', counts: [{ step: 'convert', done: 2, failed: 1 }] };
	assert.deepEqual(runProgress([last], null), {
		active: false,
		steps: { convert: { done: 2, failed: 1, running: 0, waiting: 0, total: 3 } }
	});
	const active = { run: 4, state: 'active', counts: [{ step: 'convert', waiting: 1 }] };
	const jobs = [
		{ step: 'convert', state: 'done' },
		{ step: 'convert', state: 'running' }
	];
	assert.deepEqual(runProgress([active, last], { run: 4, jobs }), {
		active: true,
		steps: { convert: { done: 1, failed: 0, running: 1, waiting: 1, total: 3 } }
	});
	// The jobs of another run are not of this one.
	assert.equal(runProgress([active, last], { run: 3, jobs }).steps.convert.done, 0);
});

test('the state of a card: the run while it goes on, then what the next run does', () => {
	const now = { done: 1, failed: 0, running: 1, waiting: 1, total: 3 };
	assert.equal(cardState(true, now, { jobs: 3 }), 'running');
	assert.equal(cardState(true, { ...now, running: 0 }, { jobs: 3 }), 'queued');
	assert.equal(cardState(false, { done: 1, failed: 2, total: 3 }, { exist: 1 }), 'failed');
	assert.equal(cardState(false, null, { jobs: 3 }), 'torun');
	assert.equal(cardState(false, null, { refused: 1, jobs: 3 }), 'refused');
	assert.equal(cardState(false, null, { waiting: 3 }), 'queued');
	assert.equal(cardState(false, null, { blocked: 3 }), 'blocked');
	assert.equal(cardState(false, null, { exist: 3 }), 'exists');
	assert.equal(cardState(false, null, {}), null);
	assert.equal(cardState(false, null, null), null);
});

test('a card has a line for each thing that it says, and grows with them', () => {
	const keys = ['jobs', 'waiting', 'exist'];
	const step = { task: {}, preview: { jobs: 8, exist: 4 } };
	assert.equal(cardLines({ scan: true }, keys), 1);
	assert.equal(cardLines({ task: null, preview: { jobs: 8 } }, keys), 1);
	assert.equal(cardLines({ task: null, failed: 2, temporary: true }, keys), 3);
	assert.equal(cardLines({ task: {}, preview: {} }, keys), 1);
	assert.equal(cardLines(step, keys), 2);
	assert.equal(cardLines({ ...step, failed: 8 }, keys), 3);
	assert.equal(cardLines({ ...step, failed: 8, temporary: true }, keys), 4);
	assert.equal(cardLines({ ...step, running: true, failed: 2 }, keys), 2);
	assert.equal(cardLines({ ...step, mark: 'changed' }, keys), 1);
	assert.equal(cardHeight(1), 64);
	assert.equal(cardHeight(3), 100);
	assert.equal(cardHeight(0), 64);
});
