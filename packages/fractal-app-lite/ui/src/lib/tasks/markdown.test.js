// Run with `node --test` (pixi run -e app ui-unit).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blocks, spans } from './markdown.js';

test('the parts of a line', () => {
	assert.deepEqual(spans('plain'), [{ kind: 'text', text: 'plain' }]);
	assert.deepEqual(spans('above ``threshold`` and `x`.'), [
		{ kind: 'text', text: 'above ' },
		{ kind: 'code', text: 'threshold' },
		{ kind: 'text', text: ' and ' },
		{ kind: 'code', text: 'x' },
		{ kind: 'text', text: '.' }
	]);
	assert.deepEqual(spans('a **bold** and *thin* word'), [
		{ kind: 'text', text: 'a ' },
		{ kind: 'b', text: 'bold' },
		{ kind: 'text', text: ' and ' },
		{ kind: 'i', text: 'thin' },
		{ kind: 'text', text: ' word' }
	]);
	assert.deepEqual(spans('2 * 3 * 4'), [{ kind: 'text', text: '2 * 3 * 4' }]);
});

test('a link is a link only with an address of the web', () => {
	assert.deepEqual(spans('see [the page](https://example.org/a_b).'), [
		{ kind: 'text', text: 'see ' },
		{ kind: 'a', text: 'the page', href: 'https://example.org/a_b' },
		{ kind: 'text', text: '.' }
	]);
	for (const bad of ['[x](javascript:alert(1))', '[x](data:text/html,hi)', '[x](/local)', '<script>x</script>']) {
		assert.deepEqual(spans(bad), [{ kind: 'text', text: bad }]);
	}
});

test('the lines of a docstring are one paragraph, and an empty line starts the next', () => {
	const found = blocks('Segment the bright objects, in 2D or in 3D. An\nobject is a group.\n\nSecond one.');
	assert.deepEqual(
		found.map((block) => [block.kind, block.text]),
		[
			['p', 'Segment the bright objects, in 2D or in 3D. An object is a group.'],
			['p', 'Second one.']
		]
	);
	assert.deepEqual(found[1].spans, [{ kind: 'text', text: 'Second one.' }]);
	assert.deepEqual(blocks(''), []);
	assert.deepEqual(blocks(null), []);
});

test('headings, lists and code', () => {
	const text = [
		'# Title',
		'Text',
		'- one',
		'  goes on',
		'- two with `code`',
		'1. three',
		'',
		'```',
		'x = 1',
		'  y = **2**',
		'```',
		'after'
	].join('\n');
	const found = blocks(text);
	assert.deepEqual(
		found.map((block) => [block.kind, block.text]),
		[
			['h', 'Title'],
			['p', 'Text'],
			['li', 'one goes on'],
			['li', 'two with `code`'],
			['li', 'three'],
			['code', 'x = 1\n  y = **2**'],
			['p', 'after']
		]
	);
	assert.equal(found[0].level, 1);
	assert.equal(found[3].spans[1].kind, 'code');
	assert.equal(found[5].spans, undefined);
	// A block of code with no end takes the rest.
	assert.deepEqual(blocks('```\nopen'), [{ kind: 'code', text: 'open' }]);
});
