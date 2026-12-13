// Run with `node --test` (pixi run -e app ui-unit).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { layout } from './layout.js';

const SIZE = { width: 100, height: 30, lane: 10, gap: 10, row: 50, margin: 5 };
const nodes = (...ids) => ids.map((id) => ({ id }));
const edges = (...pairs) => pairs.map((pair) => ({ from: pair[0], to: pair[1] }));
const byId = (drawn) => Object.fromEntries(drawn.nodes.map((node) => [node.id, node]));
const overlap = (a, b) => a.y === b.y && a.x < b.x + SIZE.width && b.x < a.x + SIZE.width;

// The workflow of the demo: two of its edges skip a rank.
const demo = () =>
	layout(
		nodes('scan', 'convert', 'nuclei', 'measure', 'table'),
		edges(['scan', 'convert'], ['convert', 'nuclei'], ['convert', 'measure'], ['nuclei', 'measure'], ['scan', 'table'], ['measure', 'table']),
		SIZE
	);

test('the ranks go down the page: a node is one row under its lowest input', () => {
	const at = byId(demo());
	assert.deepEqual(
		['scan', 'convert', 'nuclei', 'measure', 'table'].map((id) => at[id].y),
		[5, 55, 105, 155, 205]
	);
});

test('an edge that skips ranks passes beside the nodes between its ends, not through them', () => {
	const drawn = demo();
	const at = byId(drawn);
	const long = drawn.edges.find((edge) => edge.from === 'scan' && edge.to === 'table');
	// Its lane is a vertical line at each rank that it crosses.
	const lanes = [...long.path.matchAll(/L([\d.-]+),([\d.-]+)/g)].map((m) => [Number(m[1]), Number(m[2])]);
	assert.equal(lanes.length, 3);
	for (const [x, bottom] of lanes) {
		const rank = Object.values(at).find((node) => node.y + SIZE.height === bottom);
		assert.ok(x < rank.x || x > rank.x + SIZE.width, `the lane at ${x} crosses ${rank.id}`);
	}
	const skip = drawn.edges.find((edge) => edge.from === 'convert' && edge.to === 'measure');
	const [[x]] = [...skip.path.matchAll(/L([\d.-]+),/g)].map((m) => [Number(m[1])]);
	assert.ok(x < at.nuclei.x || x > at.nuclei.x + SIZE.width);
	assert.equal(drawn.edges.length, 6);
});

test('a long edge runs straight: all its lanes at one place, even where nodes must move aside', () => {
	const dense = layout(
		nodes('scan', 'convert', 'illum', 'nuclei', 'cells', 'measure_n', 'measure_c', 'table'),
		edges(
			['scan', 'convert'], ['convert', 'illum'], ['illum', 'nuclei'], ['illum', 'cells'], ['nuclei', 'cells'],
			['illum', 'measure_n'], ['nuclei', 'measure_n'], ['illum', 'measure_c'], ['cells', 'measure_c'],
			['scan', 'table'], ['measure_n', 'table'], ['measure_c', 'table']
		),
		SIZE
	);
	for (const drawn of [demo(), dense]) {
		for (const edge of drawn.edges) {
			const xs = [...edge.path.matchAll(/L([\d.-]+),/g)].map((m) => Number(m[1]));
			for (const x of xs) assert.ok(Math.abs(x - xs[0]) < 0.5, `${edge.from} → ${edge.to} bends: ${xs}`);
		}
		for (const one of drawn.nodes) for (const two of drawn.nodes) if (one !== two) assert.ok(!overlap(one, two));
	}
});

test('the nodes of a rank sit side by side, apart, and the drawing holds them', () => {
	const drawn = layout(
		nodes('scan', 'a', 'b', 'c', 'd'),
		edges(['scan', 'a'], ['scan', 'b'], ['scan', 'c'], ['a', 'd'], ['b', 'd'], ['c', 'd']),
		SIZE
	);
	const at = byId(drawn);
	const middle = [at.a, at.b, at.c].sort((one, two) => one.x - two.x);
	for (let i = 1; i < middle.length; i++) assert.ok(middle[i].x - middle[i - 1].x >= SIZE.width + SIZE.gap - 1e-9);
	for (const node of drawn.nodes) {
		assert.ok(node.x >= SIZE.margin - 1e-9 && node.x + SIZE.width <= drawn.width - SIZE.margin + 1e-9);
		assert.ok(node.y + SIZE.height <= drawn.height - SIZE.margin);
	}
	// The fan out and the fan in are centred on the scan and on d.
	assert.ok(Math.abs(at.scan.x - at.b.x) < 0.5 && Math.abs(at.d.x - at.b.x) < 0.5);
});

test('the order inside a rank leaves out the crossings that it can', () => {
	// Drawn in the order of the input, a2 under a and b2 under b would cross.
	const drawn = layout(nodes('a', 'b', 'b2', 'a2'), edges(['a', 'a2'], ['b', 'b2']), SIZE);
	const at = byId(drawn);
	assert.equal(at.a.x < at.b.x, at.a2.x < at.b2.x);
	for (const one of drawn.nodes) for (const two of drawn.nodes) if (one !== two) assert.ok(!overlap(one, two));
});

test('the edges to unknown nodes, to the node itself, and twice the same, are left out', () => {
	const drawn = layout(nodes('a', 'b'), edges(['a', 'b'], ['a', 'b'], ['a', 'a'], ['x', 'b']), SIZE);
	assert.equal(drawn.edges.length, 1);
});

test('a cycle does not hang: the edge that closes it is left out', () => {
	const drawn = layout(nodes('a', 'b', 'c'), edges(['a', 'b'], ['b', 'c'], ['c', 'a']), SIZE);
	assert.equal(drawn.nodes.length, 3);
	assert.equal(drawn.edges.length, 2);
	// Only an edge of the cycle is left out, wherever the nodes are in the input.
	const below = layout(nodes('d', 'a', 'b'), edges(['a', 'b'], ['b', 'a'], ['a', 'd']), SIZE);
	assert.deepEqual(below.edges.map((edge) => `${edge.from}>${edge.to}`).sort(), ['a>b', 'a>d']);
	assert.ok(byId(below).d.y > byId(below).a.y);
});

test('an empty graph and a single node', () => {
	assert.deepEqual(layout([], [], SIZE), { nodes: [], edges: [], width: 10, height: 10 });
	const one = layout(nodes('a'), [], SIZE);
	assert.deepEqual([one.nodes[0].x, one.nodes[0].y, one.width], [5, 5, 110]);
});

// The same, to the right: the mirror of each test above. A rank is a box and a
// channel apart, and a node takes its height across the ranks.
const RIGHT = { ...SIZE, channel: 20, direction: 'right' };
const COLUMN = RIGHT.width + RIGHT.channel;
const beside = (a, b) => a.x === b.x && a.y < b.y + SIZE.height && b.y < a.y + SIZE.height;
const demoRight = () =>
	layout(
		nodes('scan', 'convert', 'nuclei', 'measure', 'table'),
		edges(['scan', 'convert'], ['convert', 'nuclei'], ['convert', 'measure'], ['nuclei', 'measure'], ['scan', 'table'], ['measure', 'table']),
		RIGHT
	);

test('to the right, the ranks go across the page: a node is one column after its last input', () => {
	const at = byId(demoRight());
	assert.deepEqual(
		['scan', 'convert', 'nuclei', 'measure', 'table'].map((id) => at[id].x),
		[5, 125, 245, 365, 485]
	);
});

test('to the right, an edge that skips ranks passes beside the nodes between its ends, not through them', () => {
	const drawn = demoRight();
	const at = byId(drawn);
	const long = drawn.edges.find((edge) => edge.from === 'scan' && edge.to === 'table');
	// Its lane is a horizontal line at each rank that it crosses.
	const lanes = [...long.path.matchAll(/L([\d.-]+),([\d.-]+)/g)].map((m) => [Number(m[1]), Number(m[2])]);
	assert.equal(lanes.length, 3);
	for (const [end, y] of lanes) {
		const rank = Object.values(at).find((node) => node.x + SIZE.width === end);
		assert.ok(y < rank.y || y > rank.y + SIZE.height, `the lane at ${y} crosses ${rank.id}`);
	}
	const skip = drawn.edges.find((edge) => edge.from === 'convert' && edge.to === 'measure');
	const [[y]] = [...skip.path.matchAll(/L[\d.-]+,([\d.-]+)/g)].map((m) => [Number(m[1])]);
	assert.ok(y < at.nuclei.y || y > at.nuclei.y + SIZE.height);
	assert.equal(drawn.edges.length, 6);
	// An edge leaves from the right side of a node and ends on the left side of the next.
	const first = drawn.edges.find((edge) => edge.from === 'scan' && edge.to === 'convert');
	assert.equal(Number(first.path.match(/^M([\d.-]+),/)[1]), at.scan.x + SIZE.width);
	assert.equal(first.end[0], at.convert.x);
	assert.ok(first.end[1] >= at.convert.y && first.end[1] <= at.convert.y + SIZE.height);
});

test('to the right, a long edge runs straight: all its lanes at one place, even where nodes must move aside', () => {
	const dense = layout(
		nodes('scan', 'convert', 'illum', 'nuclei', 'cells', 'measure_n', 'measure_c', 'table'),
		edges(
			['scan', 'convert'], ['convert', 'illum'], ['illum', 'nuclei'], ['illum', 'cells'], ['nuclei', 'cells'],
			['illum', 'measure_n'], ['nuclei', 'measure_n'], ['illum', 'measure_c'], ['cells', 'measure_c'],
			['scan', 'table'], ['measure_n', 'table'], ['measure_c', 'table']
		),
		RIGHT
	);
	for (const drawn of [demoRight(), dense]) {
		for (const edge of drawn.edges) {
			const ys = [...edge.path.matchAll(/L[\d.-]+,([\d.-]+)/g)].map((m) => Number(m[1]));
			for (const y of ys) assert.ok(Math.abs(y - ys[0]) < 0.5, `${edge.from} → ${edge.to} bends: ${ys}`);
		}
		for (const one of drawn.nodes) for (const two of drawn.nodes) if (one !== two) assert.ok(!beside(one, two));
	}
});

test('to the right, the nodes of a rank sit one over the other, apart, and the drawing holds them', () => {
	const drawn = layout(
		nodes('scan', 'a', 'b', 'c', 'd'),
		edges(['scan', 'a'], ['scan', 'b'], ['scan', 'c'], ['a', 'd'], ['b', 'd'], ['c', 'd']),
		RIGHT
	);
	const at = byId(drawn);
	const middle = [at.a, at.b, at.c].sort((one, two) => one.y - two.y);
	for (let i = 1; i < middle.length; i++) assert.ok(middle[i].y - middle[i - 1].y >= SIZE.height + SIZE.gap - 1e-9);
	for (const node of drawn.nodes) {
		assert.ok(node.y >= SIZE.margin - 1e-9 && node.y + SIZE.height <= drawn.height - SIZE.margin + 1e-9);
		assert.ok(node.x + SIZE.width <= drawn.width - SIZE.margin);
	}
	// The fan out and the fan in are centred on the scan and on d.
	assert.ok(Math.abs(at.scan.y - at.b.y) < 0.5 && Math.abs(at.d.y - at.b.y) < 0.5);
	// The ends of the three edges of the scan spread over its side, inside it.
	const starts = drawn.edges
		.filter((edge) => edge.from === 'scan')
		.map((edge) => Number(edge.path.match(/^M[\d.-]+,([\d.-]+)/)[1]));
	assert.equal(new Set(starts).size, 3);
	for (const y of starts) assert.ok(y > at.scan.y && y < at.scan.y + SIZE.height);
});

test('to the right, the order inside a rank leaves out the crossings that it can', () => {
	const drawn = layout(nodes('a', 'b', 'b2', 'a2'), edges(['a', 'a2'], ['b', 'b2']), RIGHT);
	const at = byId(drawn);
	assert.equal(at.a.y < at.b.y, at.a2.y < at.b2.y);
	for (const one of drawn.nodes) for (const two of drawn.nodes) if (one !== two) assert.ok(!beside(one, two));
});

test('to the right, the edges to unknown nodes, to the node itself, and twice the same, are left out', () => {
	const drawn = layout(nodes('a', 'b'), edges(['a', 'b'], ['a', 'b'], ['a', 'a'], ['x', 'b']), RIGHT);
	assert.equal(drawn.edges.length, 1);
});

test('to the right, a cycle does not hang: the edge that closes it is left out', () => {
	const drawn = layout(nodes('a', 'b', 'c'), edges(['a', 'b'], ['b', 'c'], ['c', 'a']), RIGHT);
	assert.equal(drawn.nodes.length, 3);
	assert.equal(drawn.edges.length, 2);
	const after = layout(nodes('d', 'a', 'b'), edges(['a', 'b'], ['b', 'a'], ['a', 'd']), RIGHT);
	assert.deepEqual(after.edges.map((edge) => `${edge.from}>${edge.to}`).sort(), ['a>b', 'a>d']);
	assert.ok(byId(after).d.x > byId(after).a.x);
});

test('to the right, an empty graph and a single node', () => {
	assert.deepEqual(layout([], [], RIGHT), { nodes: [], edges: [], width: 10, height: 10 });
	const one = layout(nodes('a'), [], RIGHT);
	assert.deepEqual([one.nodes[0].x, one.nodes[0].y, one.width, one.height], [5, 5, 110, 40]);
	// Two ranks: a box, a channel, a box.
	assert.equal(layout(nodes('a', 'b'), edges(['a', 'b']), RIGHT).width, 2 * SIZE.width + RIGHT.channel + 2 * SIZE.margin);
});
