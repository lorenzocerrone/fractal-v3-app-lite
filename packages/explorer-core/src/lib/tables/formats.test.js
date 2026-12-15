import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { describeTable } from '../catalogue/tables.js';
import { valueAt } from './columns.js';
import { CSV_LIMIT, openCsv, tooLarge } from './csv.js';
import { openOne } from './one.js';

// One feature table that ngio 1.1.6 wrote in AnnData, in Parquet and in CSV
// (`testing/make_tables.py`): the three readers answer the same columns and values.
const BASE = 'http://data/formats';
const folder = new URL('./testdata/formats/', import.meta.url);
const truth = JSON.parse(readFileSync(new URL('truth.json', folder), 'utf8'));
const fetch = async (request, options = {}) => {
	const url = typeof request === 'string' ? request : request.url;
	const method = options.method ?? (typeof request === 'string' ? 'GET' : request.method);
	try {
		const bytes = await readFile(new URL(url.slice(BASE.length + 1), folder));
		// A range of a file, as hyparquet asks.
		const range = /bytes=(-?\d+)-?(\d*)/.exec((options.headers ?? request.headers)?.get?.('Range') ?? options.headers?.Range ?? '');
		const headers = { 'Content-Length': String(bytes.length) };
		if (method === 'HEAD') return new Response(null, { headers });
		if (!range) return new Response(bytes, { headers });
		const from = Number(range[1]) < 0 ? bytes.length + Number(range[1]) : Number(range[1]);
		const to = range[2] === '' ? bytes.length : Number(range[2]) + 1;
		return new Response(bytes.subarray(from, to), { status: 206 });
	} catch {
		return new Response('', { status: 404 });
	}
};
const attributes = (name) => JSON.parse(readFileSync(new URL(`tables/${name}/zarr.json`, folder), 'utf8')).attributes;
const open = (name) => {
	const kind = describeTable(attributes(name), 'image');
	return openOne(BASE, { path: `tables/${name}`, format: kind.format, attributes: attributes(name) }, fetch);
};
const { columns: values, rows } = truth.features;

for (const format of truth.formats) {
	test(`a feature table in ${format}: the columns and the values that ngio wrote`, async () => {
		const kind = describeTable(attributes(`features_${format}`), 'image');
		assert.deepEqual([kind.kind, kind.explorable, kind.indexKey], ['feature', true, 'label']);
		const table = await open(`features_${format}`);
		assert.equal(table.rows, rows);
		assert.deepEqual(new Set(table.columns.map((column) => column.name)), new Set(Object.keys(values)));
		assert.deepEqual(
			Object.fromEntries(table.columns.map((column) => [column.name, column.kind])),
			{ label: 'number', area: 'number', DAPI_intensity_mean: 'number', eccentricity: 'number', neighbours: 'number', phase: 'text' }
		);
		const names = Object.keys(values);
		const data = await table.read(names);
		for (const name of names) {
			assert.deepEqual(
				Array.from({ length: rows }, (_, i) => valueAt(data[name], i)),
				values[name],
				name
			);
		}
	});
}

test('a table in CSV is read by column, as the two others', async () => {
	const table = await open('features_csv');
	const data = await table.read(['area']);
	assert.deepEqual(Object.keys(data), ['area']);
	assert.ok(data.area instanceof Float64Array);
	await assert.rejects(table.read(['nothing']), /The table has no column nothing\./);
});

test('a file in CSV above the limit is refused by its size, before it is read', async () => {
	const asked = [];
	const large = async (url, options = {}) => {
		asked.push(options.method ?? 'GET');
		return new Response(null, { headers: { 'Content-Length': '73000000' } });
	};
	await assert.rejects(openCsv(`${BASE}/t/table.csv`, { fetch: large }), (error) => {
		assert.equal(error.message, tooLarge(73_000_000));
		assert.match(error.message, /^the table is 73 MB in CSV, and the explorer reads a table in CSV whole, up to 50 MB\./);
		return true;
	});
	assert.deepEqual(asked, ['HEAD']);
	assert.equal(CSV_LIMIT, 50_000_000);
});

test('a server that says no size: the file is refused by what was read', async () => {
	const silent = async (url, options = {}) => (options.method === 'HEAD' ? new Response(null, { status: 405 }) : new Response('"a"\n1\n2\n3\n'));
	await assert.rejects(openCsv(`${BASE}/t/table.csv`, { fetch: silent, limit: 8 }), /the table is 0\.0 MB in CSV/);
	const table = await openCsv(`${BASE}/t/table.csv`, { fetch: silent });
	assert.deepEqual([table.rows, table.columns], [3, [{ name: 'a', kind: 'number', where: 'csv' }]]);
});

test('the error of a table in CSV names the table', async () => {
	await assert.rejects(openOne(BASE, { path: 'tables/none', format: 'CSV' }, fetch), /^Error: tables\/none: .*404/);
	await assert.rejects(openOne(BASE, { path: 'tables/x', format: 'JSON' }, fetch), /tables\/x: the explorer reads tables in AnnData, in Parquet and in CSV, not in JSON\./);
});
