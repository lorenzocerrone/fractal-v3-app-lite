// Run with `node --test` (pixi run -e app ui-unit).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { graphEdges, edgeKind, mainLink, linkProblem, worst, linkWords, lineage } from './edges.js';

const flow = () => ({
	scans: [{ id: 'scan' }],
	steps: [
		{ id: 'convert', primary: { from: [{ scan: 'scan', output: 'unit' }] } },
		{ id: 'nuclei', primary: { from: [{ step: 'convert', output: 'image' }] } },
		{
			id: 'measure',
			primary: { from: [{ step: 'convert', output: 'image' }], where: [{ filter: 'made' }] },
			secondary: { label: { related: [{ type: 'derived_from', from: [{ step: 'nuclei', output: 'label' }] }] } }
		}
	],
	filters: { made: { type: 'has_derived', from: [{ step: 'nuclei' }] } }
});

const link = (patch) => ({ from: 'a', output: 'x', primary: false, argument: 'label', relation: 0, type: null, via: null, ...patch });

test('an edge for each pair of nodes, with all the links between them', () => {
	const edges = graphEdges(flow());
	assert.deepEqual(edges.map((edge) => `${edge.from}>${edge.to}:${edge.links.length}`), [
		'scan>convert:1',
		'convert>nuclei:1',
		'convert>measure:1',
		'nuclei>measure:2'
	]);
	const both = edges.at(-1).links;
	assert.equal(edgeKind(both), 'secondary');
	assert.equal(mainLink(both).output, 'label');
	assert.equal(edgeKind([link({ via: { filter: 'made' } })]), 'indirect');
	assert.equal(edgeKind([link({ via: { filter: 'made' } }), link({ primary: true })]), 'primary');
	assert.equal(edgeKind([link({ primary: true, via: { source: 'labels' } })]), 'primary');
});

test('the problems of a link, on the counts of its step', () => {
	const counts = { primary: 4, secondary: { label: [{ one: 3, none: 1 }] }, final: true };
	assert.equal(linkProblem(link({ primary: true }), counts), null);
	assert.equal(linkProblem(link({ primary: true }), { ...counts, primary: 0 }).short, '0');
	assert.equal(linkProblem(link({}), counts, {}).level, 'warn');
	assert.equal(linkProblem(link({}), counts, { optional: true }), null);
	assert.equal(linkProblem(link({}), { secondary: { label: [{ none: 4 }] } }, {}).level, 'refuse');
	assert.equal(linkProblem(link({}), { secondary: { label: [{ many: 2 }] } }, { many: false }).short, 'n');
	assert.equal(linkProblem(link({}), { secondary: { label: [{ many: 2 }] } }, { many: true }), null);
	assert.equal(linkProblem(link({ via: { filter: 'f' } }), { primary: 0 }), null, 'a filter only narrows');
	assert.equal(linkProblem(link({ primary: true, via: { source: 's' } }), { primary: 0 }).short, '0', 'a source is the selection');
	const early = linkProblem(link({ primary: true }), { primary: 0, final: false });
	assert.deepEqual([early.level, early.short], ['warn', '0'], 'a count that is not final only warns');
	assert.match(early.text, /not final/);
	assert.equal(linkProblem(link({}), null), null);
	assert.equal(worst([null, { level: 'warn' }, { level: 'refuse', short: '0' }]).short, '0');
	assert.equal(worst([null]), null);
});

test('the counts of a selection that reads more scans and steps are for them all', () => {
	const shared = flow();
	shared.steps[2].secondary.label.related[0].from.push({ step: 'convert', output: 'image' });
	const edges = graphEdges(shared);
	const label = edges.find((edge) => edge.from === 'nuclei' && edge.to === 'measure').links.find((one) => !one.primary);
	assert.equal(label.shared, 2);
	assert.equal(edges.find((edge) => edge.from === 'convert' && edge.to === 'measure').links[0].shared, 1);
	const words = linkWords(label, { counts: { secondary: { label: [{ none: 3 }] } } });
	assert.equal(words.count, '1 → 0 ×3 · for all 2 inputs of this relation');
});

test('the words of a link', () => {
	const counts = { primary: 4, secondary: { label: [{ one: 3, none: 1 }] } };
	assert.deepEqual(linkWords(link({ primary: true, from: 'convert', output: 'image' }), { primaryName: 'image', counts }), {
		read: 'convert.image',
		feeds: 'image (primary)',
		count: '4 candidates'
	});
	assert.deepEqual(linkWords(link({ type: 'derived_from' }), { counts }), {
		read: 'a.x',
		feeds: 'label, derived from',
		count: '1 → 1 ×3, 1 → 0 ×1'
	});
	assert.equal(linkWords(link({ output: null, via: { filter: 'made' } })).feeds, 'label · through the filter made');
});

test('the lineage of a node: all upstream and all downstream, not the siblings', () => {
	const edges = graphEdges(flow());
	assert.deepEqual([...lineage(edges, 'nuclei')].sort(), ['convert', 'measure', 'nuclei', 'scan']);
	const fork = [...edges, { from: 'convert', to: 'other' }];
	assert.ok(!lineage(fork, 'nuclei').has('other'));
	assert.deepEqual([...lineage(edges, 'nuclei', 'up')].sort(), ['convert', 'nuclei', 'scan']);
	assert.deepEqual([...lineage(edges, 'nuclei', 'down')].sort(), ['measure', 'nuclei']);
});
