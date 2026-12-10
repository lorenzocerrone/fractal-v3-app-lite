// Run with `node --test` (pixi run -e app ui-unit).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renameId, renameFilter, renameSource, refusesId, uses } from './refs.js';

const images = { from: [{ step: 'convert', output: 'image' }] };
const workflow = () => ({
	scans: [{ id: 'convert_init', task: {}, parameters: {} }],
	steps: [
		{ id: 'convert', name: 'Convert', primary: { from: [{ scan: 'convert_init', output: 'unit' }] } },
		{
			id: 'segment',
			name: 'Segment',
			primary: { ...images, where: [{ filter: 'bright' }, { any: [{ filter: 'bright' }] }] }
		},
		{
			id: 'measure',
			name: 'Measure',
			primary: {
				...images,
				where: { type: 'has_derived', from: [{ step: 'segment' }], where: [] }
			},
			secondary: {
				label: { related: [{ type: 'derived_from', from: [{ step: 'segment', output: 'label' }] }] },
				other: { from: [{ source: 'labels' }] }
			}
		}
	],
	filters: { bright: { type: 'equals', attribute: 'values.channel', value: 'DAPI' } },
	sources: { labels: [{ step: 'segment', output: 'label' }] }
});

test('a rename of a step changes each entry that names it, and nothing else', () => {
	const before = workflow();
	const { workflow: after, changed } = renameId(before, 'step', 'segment', 'nuclei');
	assert.deepEqual(before, workflow(), 'the workflow that it reads stays as it is');
	assert.equal(after.steps[1].id, 'nuclei');
	assert.deepEqual(after.steps[2].secondary.label.related[0].from, [{ step: 'nuclei', output: 'label' }]);
	assert.deepEqual(after.steps[2].primary.where.from, [{ step: 'nuclei' }]);
	assert.deepEqual(after.sources.labels, [{ step: 'nuclei', output: 'label' }]);
	assert.deepEqual(changed, [
		'step measure · primary · where · from',
		'step measure · label · relation 1 · from',
		'source labels'
	]);
	assert.deepEqual(uses(after, 'step', 'segment'), []);
});

test('a rename of a scan', () => {
	const { workflow: after, changed } = renameId(workflow(), 'scan', 'convert_init', 'plate');
	assert.deepEqual(after.steps[0].primary.from, [{ scan: 'plate', output: 'unit' }]);
	assert.deepEqual(changed, ['step convert · primary · from']);
});

test('an id that is taken or not an id is refused', () => {
	assert.throws(() => renameId(workflow(), 'step', 'segment', 'measure'), /taken/);
	assert.throws(() => renameId(workflow(), 'step', 'segment', 'convert_init'), /taken/);
	assert.throws(() => renameId(workflow(), 'step', 'segment', 'two words'), /an id is/);
	assert.throws(() => renameId(workflow(), 'step', 'absent', 'x'), /no step absent/);
	assert.equal(refusesId(workflow(), 'segment', 'segment'), null);
	assert.deepEqual(renameId(workflow(), 'step', 'segment', 'segment').changed, []);
});

test('a rename of a filter and of a source', () => {
	const filtered = renameFilter(workflow(), 'bright', 'dapi');
	assert.deepEqual(Object.keys(filtered.workflow.filters), ['dapi']);
	assert.deepEqual(filtered.changed, [
		'step segment · primary · where · line 1',
		'step segment · primary · where · line 2 · any · line 1'
	]);
	const sourced = renameSource(workflow(), 'labels', 'masks');
	assert.deepEqual(sourced.workflow.steps[2].secondary.other.from, [{ source: 'masks' }]);
	assert.deepEqual(sourced.changed, ['step measure · other · from']);
	assert.throws(() => renameSource(workflow(), 'labels', ''), /a source has a name/);
});

test('the uses of a filter and of a source', () => {
	assert.equal(uses(workflow(), 'filter', 'bright').length, 2);
	assert.deepEqual(uses(workflow(), 'source', 'labels'), ['step measure · other · from']);
});

test('a step depends on the steps that it names, its filters and its sources', async () => {
	const { dependsOn, refusesMove } = await import('./refs.js');
	const flow = workflow();
	flow.filters.made = { type: 'has_derived', from: [{ step: 'convert' }] };
	flow.steps[1].primary.where = [{ filter: 'made' }];
	assert.deepEqual([...dependsOn(flow, 'segment')].sort(), ['convert']);
	assert.deepEqual([...dependsOn(flow, 'measure')].sort(), ['convert', 'segment']);
	assert.match(refusesMove(flow, 2, -1), /measure selects from segment/);
	assert.match(refusesMove(flow, 1, 1), /measure selects from segment/);
	assert.match(refusesMove(flow, 1, -1), /segment selects from convert/);
	flow.steps.push({ id: 'free', name: 'Free', primary: { from: [{ scan: 'convert_init' }] } });
	assert.equal(refusesMove(flow, 3, -1), null);
	assert.equal(refusesMove(flow, 3, 1), 'no step there');
});

test('the inputs of a step: its scans and its steps, through filters and sources', async () => {
	const { inputsOf } = await import('./refs.js');
	const flow = workflow();
	flow.filters.made = { type: 'has_derived', from: [{ step: 'convert' }] };
	flow.steps[1].primary.where = [{ filter: 'made' }];
	assert.deepEqual([...inputsOf(flow, 'convert')], ['convert_init']);
	assert.deepEqual([...inputsOf(flow, 'segment')], ['convert']);
	assert.deepEqual([...inputsOf(flow, 'measure')].sort(), ['convert', 'segment']);
	assert.equal(inputsOf(flow, 'nothing').size, 0);
});

test('the links of a step: what each entry feeds, and how', async () => {
	const { inputLinks } = await import('./refs.js');
	const flow = workflow();
	flow.filters.made = { type: 'has_derived', from: [{ step: 'convert' }] };
	flow.steps[2].secondary.label.related[0].where = [{ filter: 'made' }];
	const plain = (links) => links.map(({ from, output, primary, argument, relation, type, via }) =>
		[from, output, primary ? 'primary' : `${argument}/${relation}/${type}`, via && Object.keys(via)[0]].join(' '));
	assert.deepEqual(plain(inputLinks(flow, 'measure')), [
		'convert image primary ',
		'segment  primary condition',
		'segment label label/0/derived_from ',
		'convert  label/0/derived_from filter',
		'segment label other/0/null source'
	]);
	assert.deepEqual(inputLinks(flow, 'nothing'), []);
	// A cycle of sources ends.
	flow.sources.loop = [{ source: 'loop' }, { step: 'segment', output: 'label' }];
	flow.steps[2].secondary.other.from = [{ source: 'loop' }];
	assert.equal(inputLinks(flow, 'measure').filter((one) => one.via?.source === 'loop').length, 1);
});

test('a filter that names a filter: the step reads what both name, and a cycle of filters ends', async () => {
	const { inputLinks, dependsOn, refusesMove } = await import('./refs.js');
	const flow = workflow();
	flow.filters.outer = { filter: 'inner' };
	flow.filters.inner = { all: [{ type: 'has_derived', from: [{ step: 'convert' }] }, { filter: 'outer' }] };
	flow.steps.push({ id: 'late', name: 'Late', primary: { from: [{ scan: 'convert_init' }], where: [{ filter: 'outer' }] } });
	const through = inputLinks(flow, 'late').filter((one) => one.via);
	assert.deepEqual(through.map((one) => [one.from, one.via.filter]), [['convert', 'outer']]);
	assert.ok(dependsOn(flow, 'late').has('convert'));
	// late, moved above convert, would read it before it is made.
	flow.steps.splice(1, 0, flow.steps.pop());
	assert.match(refusesMove(flow, 1, -1), /late selects from convert/);
});
