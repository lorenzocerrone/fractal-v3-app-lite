// Run with `node --test` (pixi run -e app ui-unit).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { autoText, countWords, counted, entryText, examplePair, firstCandidate, noun, shortPath } from './bindings.js';
import { RELATIONS, BINDING_MODES, INTERMEDIATE_TOGGLE } from '../words.js';

const well = { accepts: { type: 'well' }, default: { parent_of: 'unit' } };

test('an argument is named by its role, else by its type', () => {
	assert.equal(noun({ accepts: { type: 'auxiliary', role: 'unit' } }), 'unit');
	assert.equal(noun({ accepts: { type: 'label' } }), 'label');
	assert.equal(counted(1, 'image'), '1 image');
	assert.equal(counted(3, 'image'), '3 images');
	assert.equal(counted(2, 'mesh'), '2 meshes');
});

test('a default rule says what it gives, not its mode', () => {
	assert.equal(autoText(well, 'unit'), 'Auto: the well that holds it');
	assert.equal(autoText({ ...well, default: { parent_of: 'other' } }, 'unit'), 'Auto: the well that holds other');
	assert.equal(autoText({ accepts: { type: 'image' }, default: { same_as: 'unit' } }, 'unit'), 'Auto: the same node as it');
	assert.equal(
		autoText({ accepts: { type: 'image' }, default: { role: 'plate', ancestor_of: 'unit' } }, 'unit'),
		'Auto: the nearest plate that holds it'
	);
	assert.equal(autoText({ accepts: { type: 'label' } }, 'image'), null);
});

test('the counts of a relation in words, with a level', () => {
	const of = (counts, more = {}) => countWords(counts, { type: 'label', per: 'image', ...more });
	assert.deepEqual(
		[of({ none: 0, one: 8, many: 0 }).level, of({ none: 0, one: 8, many: 0 }).text],
		['ok', '✓ 1 label each']
	);
	assert.deepEqual(
		[of({ none: 3, one: 5, many: 0 }).level, of({ none: 3, one: 5, many: 0 }).text],
		['warn', '⚠ 3 images have no label']
	);
	assert.equal(of({ none: 1, one: 0, many: 0 }).text, '⚠ 1 image has no label');
	assert.equal(of({ none: 3, one: 5, many: 0 }, { optional: true }).level, 'ok');
	assert.equal(of({ none: 0, one: 0, many: 2 }).level, 'refuse');
	assert.equal(of({ none: 0, one: 0, many: 2 }, { many: true }).text, '✓ several for 2 images');
	assert.equal(of({ none: 0, one: 0, many: 0 }).level, 'quiet');
	assert.equal(of(undefined), null);
});

test('an example pair is a job that ran, while the draft still selects its nodes', () => {
	const nodes = [
		{ owner: 'segment', provenance: { primary: { node: 'x', path: 'p/A/1/0', id: null } } },
		{
			owner: 'measure',
			provenance: {
				primary: { node: 'a', path: 'p/A/1/0', id: null },
				secondary: { label: { node: 'b', path: 'p/A/1/0/labels/nuclei', id: null } }
			}
		},
		{
			owner: 'measure',
			provenance: {
				primary: { node: 'c', path: 'p/A/2/0' },
				secondary: { label: { node: 'd', path: 'p/A/2/0/labels/nuclei' } }
			}
		}
	];
	const selected = { image: [['p/A/1/0', null], ['p/A/2/0', null]], label: [['p/A/2/0/labels/nuclei', null]] };
	// The first job took a label that the draft does not select any more: the second.
	assert.deepEqual(examplePair(nodes, 'measure', selected, 'image'), {
		primary: { path: 'p/A/2/0', id: null },
		secondary: [{ name: 'label', refs: [{ path: 'p/A/2/0/labels/nuclei', id: null }] }]
	});
	assert.equal(examplePair(nodes, 'measure', { image: [], label: [] }, 'image'), null);
	assert.equal(examplePair(nodes, 'well_table', selected, 'well'), null);
	assert.equal(examplePair(nodes, 'measure', null, 'image'), null);
	// A secondary of many nodes.
	const many = [{ owner: 'w', provenance: { primary: { node: 'w', path: 'p/A/1' }, secondary: { tables: [{ path: 'p/A/1/0/tables/t' }] } } }];
	assert.equal(
		examplePair(many, 'w', { well: [['p/A/1', null]], tables: [['p/A/1/0/tables/t', null]] }, 'well').secondary[0].refs.length,
		1
	);
	// An optional argument that got no node: null in the provenance, no node in the pair.
	const optional = [{ owner: 'm', provenance: { primary: { node: 'a', path: 'p/A/1/0' }, secondary: { mask: null } } }];
	assert.deepEqual(examplePair(optional, 'm', { image: [['p/A/1/0', null]] }, 'image').secondary, [
		{ name: 'mask', refs: [] }
	]);
	assert.deepEqual(firstCandidate(selected, 'image'), { path: 'p/A/1/0', id: null });
	assert.equal(firstCandidate({}, 'image'), null);
});

test('a path is short beside its base, and an entry says the name of its step', () => {
	assert.equal(shortPath('p/A/1/0/labels/nuclei', 'p/A/1/0'), 'labels/nuclei');
	assert.equal(shortPath('p/A/1/0b', 'p/A/1/0'), 'p/A/1/0b');
	const steps = [{ id: 'segment', name: 'Segment nuclei' }, { id: 'measure' }];
	assert.equal(entryText({ step: 'segment', output: 'label' }, steps), 'Segment nuclei · label');
	assert.equal(entryText({ step: 'measure' }, steps), 'measure · any output');
	assert.equal(entryText({ scan: 'convert_init', output: 'unit' }, steps), 'convert_init · unit');
	assert.equal(entryText({ dataset: true }), 'the dataset');
});

test('the words of the bindings start with a capital where they head a control', () => {
	for (const key of ['derived_from', 'descendant_of', 'ancestor_of', 'sibling_of']) assert.ok(RELATIONS[key].label);
	assert.equal(RELATIONS.derived_from.label, 'made from it');
	for (const mode of Object.values(BINDING_MODES)) assert.equal(mode.label[0], mode.label[0].toUpperCase());
	assert.equal(INTERMEDIATE_TOGGLE.label, 'Intermediate (cleaned up)');
});
