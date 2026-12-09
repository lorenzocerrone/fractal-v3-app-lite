import assert from 'node:assert/strict';
import { test } from 'node:test';
import { csvRows, parseCsv } from './csv.js';
import { placeKey, readConditions, withConditions } from './conditions.js';

test('CSV as ngio writes a condition table: quoted text, bare numbers', () => {
	assert.deepEqual(csvRows('"drug","dose"\n"drug 1",20\n'), { names: ['drug', 'dose'], rows: [{ drug: 'drug 1', dose: 20 }] });
	// A quoted number is text; an empty cell is missing; an empty quoted cell is text.
	assert.deepEqual(csvRows('a,b,c\r\n"7",,""\r\n').rows, [{ a: '7', b: null, c: '' }]);
	// Quotes in quotes, a comma and a line break in a cell.
	assert.deepEqual(parseCsv('x\n"a ""b"", c\nd"\n').cells, [['x'], ['a "b", c\nd']]);
	assert.deepEqual(csvRows(''), { names: [], rows: [] });
});

const source = 'http://h/t';
const files = {
	'A/1/0/tables/condition_table/table.csv': '"drug","dose"\n"DMSO",0\n',
	'A/2/0/tables/condition_table/table.csv': '"drug","dose","row"\n"drug A",10,"A"\n"drug B",10,"A"\n'
};
const fetch = async (url) => {
	const path = url.slice(source.length + 1);
	return path in files ? new Response(files[path]) : new Response('', { status: 404 });
};
const refs = [
	{ path: 'A/1/0/tables/condition_table', place: { row: 'A', column: '01', path_in_well: '0' } },
	{ path: 'A/2/0/tables/condition_table', place: { row: 'A', column: '2', path_in_well: '0' } }
];

test('the conditions of each image, by place; several values in one text', async () => {
	const found = await readConditions(source, refs, { fetch });
	assert.deepEqual(found.names, ['drug', 'dose']);
	assert.deepEqual(found.byPlace.get(placeKey('A', 1, '0')), { drug: 'DMSO', dose: '0' });
	assert.deepEqual(found.byPlace.get(placeKey('A', '02', '0')), { drug: 'drug A, drug B', dose: '10' });
	assert.deepEqual(found.several, ['A/2/0/tables/condition_table']);
});

test('the conditions as text columns of a table, by the place of each row', async () => {
	const text = (labels, codes) => ({ labels, codes: Int32Array.from(codes) });
	const table = {
		rows: 4,
		columns: [
			{ name: 'row', kind: 'text', where: 'x' },
			{ name: 'column', kind: 'number', where: 'x' },
			{ name: 'path_in_well', kind: 'text', where: 'x' },
			{ name: 'dose', kind: 'number', where: 'x' }
		],
		read: async (names) => {
			const all = {
				row: text(['A'], [0, 0, 0, 0]),
				column: Float64Array.from([1, 1, 2, 3]),
				path_in_well: text(['0'], [0, 0, 0, 0]),
				dose: Float64Array.from([1, 2, 3, 4])
			};
			return Object.fromEntries(names.map((name) => [name, all[name]]));
		}
	};
	const joined = withConditions(table, await readConditions(source, refs, { fetch }));
	// A condition with the name of a column of the table gets another name.
	assert.deepEqual(joined.conditions, ['drug', 'dose (condition)']);
	assert.equal(joined.columns.at(-1).where, 'condition');
	const data = await joined.read(['drug', 'dose (condition)', 'dose']);
	assert.deepEqual(Object.keys(data).sort(), ['dose', 'dose (condition)', 'drug']);
	const values = (column) => Array.from(column.codes, (code) => (code < 0 ? null : column.labels[code]));
	assert.deepEqual(values(data.drug), ['DMSO', 'DMSO', 'drug A, drug B', null]);
	assert.deepEqual(values(data['dose (condition)']), ['0', '0', '10', null]);
	assert.deepEqual(Array.from(data.dose), [1, 2, 3, 4]);
	// No condition: the table as it was.
	assert.equal(withConditions(table, { names: [], byPlace: new Map(), several: [] }), table);
});
