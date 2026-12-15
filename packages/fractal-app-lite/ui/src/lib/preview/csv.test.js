// Run with `node --test` (pixi run -e app ui-unit).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WHOLE, START, linesOf, numberText, tableOf, pick } from './csv.js';

const texts = (lines) => lines.map((line) => line.map((one) => one.text));

test('a header and its rows', () => {
	const found = tableOf('row,column,drug\nB,2,DMSO\nB,3,drugA\n');
	assert.deepEqual(found.columns.map((one) => one.name), ['row', 'column', 'drug']);
	assert.deepEqual(found.columns.map((one) => one.key), [0, 1, 2]);
	assert.deepEqual(found.rows, [
		['B', '2', 'DMSO'],
		['B', '3', 'drugA']
	]);
	// A last line with no line break is a line of a whole file.
	assert.equal(tableOf('a,b\n1,2\n3,4').rows.length, 2);
	// A header alone: its columns, none to the right, and no row. An empty file: nothing.
	assert.deepEqual(tableOf('a,b\n'), {
		columns: [
			{ key: 0, name: 'a', numeric: false },
			{ key: 1, name: 'b', numeric: false }
		],
		rows: []
	});
	assert.deepEqual(tableOf(''), { columns: [], rows: [] });
	// A byte order mark is not of the first name.
	assert.equal(tableOf('﻿a,b\n1,2\n').columns[0].name, 'a');
});

test('quotes, a doubled quote, a comma and a line break inside quotes', () => {
	// As pyarrow writes a table for ngio: each text in quotes, the numbers bare.
	const text = '"row","note","dose"\n"B","a ""b"", c",0.5\n"C","two\nlines",\n';
	assert.deepEqual(texts(linesOf(text)), [
		['row', 'note', 'dose'],
		['B', 'a "b", c', '0.5'],
		['C', 'two\nlines', '']
	]);
	assert.deepEqual(linesOf('"",x\n')[0], [
		{ text: '', quoted: true },
		{ text: 'x', quoted: false }
	]);
	// A quote that does not open a cell is a character of it.
	assert.deepEqual(texts(linesOf('5" disk,b\n')), [['5" disk', 'b']]);
});

test('lines that end with CRLF, with CR, and empty lines', () => {
	assert.deepEqual(texts(linesOf('a,b\r\n1,2\r\n')), [['a', 'b'], ['1', '2']]);
	assert.deepEqual(texts(linesOf('a,b\r1,2\r')), [['a', 'b'], ['1', '2']]);
	assert.deepEqual(texts(linesOf('a,b\r\n\r\n1,2\n\n')), [['a', 'b'], ['1', '2']]);
	// A line break inside quotes stays as it is written.
	assert.deepEqual(texts(linesOf('a\r\n"x\r\ny"\r\n')), [['a'], ['x\r\ny']]);
});

test('a last line that is cut is dropped from the start of a file', () => {
	assert.deepEqual(tableOf('a,b\n1,2\n3,', true).rows, [['1', '2']]);
	// Cut inside quotes, where a line break is no end of a line.
	assert.deepEqual(tableOf('a,b\n1,2\n3,"x\ny', true).rows, [['1', '2']]);
	// Cut at the end of a line: every line stays.
	assert.equal(tableOf('a,b\n1,2\n3,4\n', true).rows.length, 2);
	// No line break in what was read: no column, which the reader says.
	assert.deepEqual(tableOf('a,b,c', true), { columns: [], rows: [] });
	assert.ok(START < WHOLE);
});

test('a column of numbers: no cell in quotes, and each a number or empty', () => {
	const text = 'label,area,name,code,mixed,none,flag\n1,20.5,"a","7",3,,true\n2,,"b","8",x,,false\n3,1e-3,"c","9",5,,true\n';
	const found = tableOf(text);
	assert.deepEqual(
		found.columns.map((one) => [one.name, one.numeric]),
		[
			['label', true],
			['area', true],
			['name', false],
			['code', false], // a number in quotes is a text
			['mixed', false],
			['none', true],
			['flag', false]
		]
	);
	for (const one of ['12', '-3.5', '+.5', '5.', '1e6', '2.5E-3', 'nan', 'NaN', '-inf', 'Infinity']) {
		assert.equal(numberText(one), true, one);
	}
	for (const one of ['', ' 1', '1 µM', '0x1f', '1,5', 'B03', '--1', 'e5', '.']) {
		assert.equal(numberText(one), false, one);
	}
});

test('a line with fewer or more cells than the first, and the columns in view', () => {
	const found = tableOf('a,b,c\n1\n1,2,3,4\n');
	assert.deepEqual(found.rows, [
		['1', '', ''],
		['1', '2', '3']
	]);
	assert.deepEqual(pick(found.rows, [2, 0]), [
		{ 2: '', 0: '1' },
		{ 2: '3', 0: '1' }
	]);
});

test('two columns with one name: each one shows its own cells', () => {
	const found = tableOf('a,a,b\n1,2,3\n');
	assert.deepEqual(found.columns.map((one) => [one.key, one.name]), [[0, 'a'], [1, 'a'], [2, 'b']]);
	assert.deepEqual(found.rows, [['1', '2', '3']]);
	assert.deepEqual(pick(found.rows, [0, 1]), [{ 0: '1', 1: '2' }]);
});
