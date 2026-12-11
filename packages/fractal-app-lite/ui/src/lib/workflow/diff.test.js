// Run with `node --test` (pixi run -e app ui-unit).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normal, same, sameWorkflow } from './normal.js';
import { diff, selectionText, changeWords } from './diff.js';

const task = (name) => ({ package: 'example-tasks', name, version: '1.0.0' });
// The draft of the page, and the same workflow as a run stores its copy.
const DRAFT = {
	scans: [{ id: 'scan', task: task('convert_init'), parameters: { raw_path: '/raw' } }],
	steps: [
		{ id: 'convert', name: 'Convert', task: task('convert'), parameters: {}, primary: { from: [{ scan: 'scan', output: 'unit' }] } },
		{
			id: 'segment',
			name: 'Segment',
			task: task('segment'),
			parameters: { threshold: 0.5, fill: false },
			primary: { from: [{ step: 'convert', output: 'image' }] }
		},
		{
			id: 'measure',
			name: 'Measure',
			task: task('measure'),
			parameters: {},
			primary: { from: [{ step: 'convert', output: 'image' }] },
			secondary: { label: { related: [{ type: 'derived_from', from: [{ step: 'segment', output: 'label' }] }] } }
		}
	]
};
const COPY = {
	scans: [{ id: 'scan', task: task('convert_init'), parameters: { raw_path: '/raw' } }],
	steps: [
		{
			id: 'convert',
			name: 'Convert',
			task: task('convert'),
			parameters: {},
			primary: { from: [{ scan: 'scan', output: 'unit' }], where: [] },
			secondary: {},
			temporary: false
		},
		{
			id: 'segment',
			name: 'Segment',
			task: task('segment'),
			parameters: { fill: false, threshold: 0.5 },
			primary: { from: [{ step: 'convert', output: 'image' }], where: [] },
			secondary: {},
			temporary: false
		},
		{
			id: 'measure',
			name: 'Measure',
			task: task('measure'),
			parameters: {},
			primary: { from: [{ step: 'convert', output: 'image' }], where: [] },
			secondary: {
				label: { related: [{ from: [{ step: 'segment', output: 'label' }], where: [], type: 'derived_from' }], anchor: null }
			},
			temporary: false
		}
	],
	filters: {},
	sources: {}
};
const change = (edit) => {
	const flow = JSON.parse(JSON.stringify(DRAFT));
	edit(flow);
	return flow;
};

test('the copy of a run and the draft of the page say the same', () => {
	assert.ok(sameWorkflow(DRAFT, COPY));
	assert.deepEqual(diff(COPY, DRAFT), []);
	assert.ok(same(normal(COPY), DRAFT));
	// The normal form is the form that the page edits: no default is written out.
	const found = normal(COPY);
	assert.equal('filters' in found, false);
	assert.equal('secondary' in found.steps[0], false);
	assert.equal('temporary' in found.steps[0], false);
	assert.equal('where' in found.steps[0].primary, false);
	assert.equal('anchor' in found.steps[2].secondary.label, false);
	assert.deepEqual(found.steps[0].primary.from, [{ scan: 'scan', output: 'unit' }]);
	// It is a copy: a change of it changes nothing of the run.
	found.steps[0].name = 'other';
	assert.equal(COPY.steps[0].name, 'Convert');
});

test('a parameter that looks empty is a value', () => {
	const found = normal({ steps: [{ id: 'a', parameters: { on: false, list: [], text: '', none: null }, primary: { from: [] } }] });
	assert.deepEqual(found.steps[0].parameters, { on: false, list: [], text: '', none: null });
	assert.deepEqual(found.steps[0].primary, { from: [] });
	assert.deepEqual(normal(null), { scans: [], steps: [] });
	assert.equal(same({ a: 1, b: [1, { c: 2 }] }, { b: [1, { c: 2 }], a: 1 }), true);
	assert.equal(same([1, 2], [2, 1]), false);
	assert.equal(same({ a: 1 }, { a: 1, b: undefined }), false);
	assert.equal(same(null, {}), false);
});

test('a parameter, a name and a task that changed', () => {
	const after = change((flow) => {
		flow.steps[1].parameters.threshold = 0.3;
		delete flow.steps[1].parameters.fill;
		flow.steps[1].parameters.sigma = 2;
		flow.steps[1].name = 'Segment nuclei';
		flow.steps[1].task.version = '1.1.0';
	});
	assert.deepEqual(diff(COPY, after), [
		{
			kind: 'step',
			id: 'segment',
			name: 'Segment nuclei',
			change: 'changed',
			parts: [
				{ what: 'name', before: 'Segment', after: 'Segment nuclei' },
				{ what: 'task', before: 'example-tasks segment 1.0.0', after: 'example-tasks segment 1.1.0' },
				{ what: 'parameter fill', before: 'false', after: 'not given' },
				{ what: 'parameter threshold', before: '0.5', after: '0.3' },
				{ what: 'parameter sigma', before: 'not given', after: '2' }
			]
		}
	]);
});

test('a step that was removed, added and moved', () => {
	const removed = change((flow) => flow.steps.pop());
	assert.deepEqual(diff(COPY, removed), [{ kind: 'step', id: 'measure', name: 'Measure', change: 'removed', parts: [] }]);
	assert.deepEqual(diff(removed, COPY), [{ kind: 'step', id: 'measure', name: 'Measure', change: 'added', parts: [] }]);
	// A new step in the middle moves no other step.
	const added = change((flow) => flow.steps.splice(1, 0, { id: 'blur', name: 'Blur', task: task('blur'), parameters: {}, primary: { from: [] } }));
	assert.deepEqual(diff(COPY, added).map((one) => [one.id, one.change]), [['blur', 'added']]);
	const moved = change((flow) => flow.steps.splice(1, 2, flow.steps[2], flow.steps[1]));
	assert.deepEqual(diff(COPY, moved), [
		{ kind: 'step', id: 'segment', name: 'Segment', change: 'changed', parts: [{ what: 'position', before: '2', after: '3' }] },
		{ kind: 'step', id: 'measure', name: 'Measure', change: 'changed', parts: [{ what: 'position', before: '3', after: '2' }] }
	]);
});

test('the inputs of a step, a temporary step, a scan, a filter and a source', () => {
	const after = change((flow) => {
		flow.steps[1].primary.where = { all: [{ filter: 'bright' }] };
		delete flow.steps[2].secondary;
		flow.steps[0].temporary = true;
		flow.scans[0].parameters.raw_path = '/other';
		flow.filters = { bright: { all: [] } };
		flow.sources = { images: [{ step: 'convert', output: 'image' }] };
	});
	const found = diff(COPY, after);
	assert.deepEqual(
		found.map((one) => [one.kind, one.id, one.change]),
		[
			['scan', 'scan', 'changed'],
			['step', 'convert', 'changed'],
			['step', 'segment', 'changed'],
			['step', 'measure', 'changed'],
			['filter', 'bright', 'added'],
			['source', 'images', 'added']
		]
	);
	assert.deepEqual(found[0].parts, [{ what: 'parameter raw_path', before: '/raw', after: '/other' }]);
	assert.deepEqual(found[1].parts, [{ what: 'temporary', before: 'no', after: 'yes' }]);
	assert.deepEqual(found[2].parts, [
		{ what: 'primary input', before: 'convert · image', after: 'convert · image where {"all":[{"filter":"bright"}]}' }
	]);
	assert.deepEqual(found[3].parts, [
		{ what: 'input label', before: 'derived from segment · label', after: 'the default' }
	]);
	const other = change((flow) => (flow.filters = { bright: { all: [{ type: 'equals', attribute: 'name', value: 'x' }] } }));
	assert.equal(diff(after, other).find((one) => one.kind === 'filter').change, 'changed');
	assert.equal(diff(after, other).find((one) => one.kind === 'source').change, 'removed');
});

test('a selection in a few words', () => {
	assert.equal(selectionText(null), 'the default');
	assert.equal(selectionText({ from: [] }), 'nothing');
	assert.equal(selectionText({ from: [{ source: 'images' }, { scan: 'scan', output: 'well' }] }), 'source images, scan · well');
	assert.equal(
		selectionText({ related: [{ type: 'descendant_of', from: [{ step: 'measure', output: 'table' }] }], anchor: 'well' }),
		'descendant of measure · table; from well'
	);
});

test('the changes as phrases with no subject', () => {
	const step = (id, name, parameters = {}) => ({ id, name, task: task(id), parameters, primary: { from: [] } });
	const before = { scans: [], steps: [step('segment', 'Segment', { threshold: 0.5 })] };
	const words = (after) => changeWords(diff(before, after));
	assert.deepEqual(words(before), []);
	assert.deepEqual(words({ scans: [], steps: [...before.steps, step('measure', 'Measure')] }), ['added the step Measure']);
	assert.deepEqual(
		words({ scans: [], steps: [...before.steps, step('a', 'A'), step('b', 'B'), step('c', 'C')] }),
		['added the steps A, B and C']
	);
	assert.deepEqual(words({ scans: [], steps: [] }), ['removed the step Segment']);
	assert.deepEqual(words({ scans: [], steps: [step('segment', 'Segment', { threshold: 0.7 })] }), [
		'set threshold of the step Segment to 0.7'
	]);
	assert.deepEqual(words({ scans: [], steps: [step('segment', 'Nuclei', { threshold: 0.5 })] }), [
		'renamed the step Segment to Nuclei'
	]);
	// A parameter that is no longer given is removed, not set; a new one is set.
	assert.deepEqual(words({ scans: [], steps: [step('segment', 'Segment', {})] }), ['removed threshold of the step Segment']);
	assert.deepEqual(words({ scans: [], steps: [step('segment', 'Segment', { threshold: 0.5, fill: true })] }), [
		'set fill of the step Segment to true'
	]);
	// A filter or a source that changed: its name, with no part.
	const filtered = (where) => ({ ...before, filters: { bright: { where } }, sources: { raw: { path: where } } });
	assert.deepEqual(changeWords(diff(filtered('a'), filtered('b'))), ['changed the filter bright', 'changed the source raw']);
	assert.deepEqual(changeWords(diff(before, filtered('a'))), ['added the filter bright', 'added the source raw']);
	// What was added comes first, then each change, with what changed in it.
	assert.deepEqual(
		words({ scans: [], steps: [step('segment', 'Nuclei', { threshold: 0.7 }), step('measure', 'Measure')] }),
		['added the step Measure', 'changed the name and the parameter threshold of the step Nuclei']
	);
});
