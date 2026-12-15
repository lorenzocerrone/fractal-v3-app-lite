// The first rows of a table in AnnData, on a feature table that ngio wrote in
// AnnData, in Parquet and in CSV: the rows of the reader are the values of the table.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as zarr from 'zarrita';
import { openAnnData } from './anndata.js';
import { cell } from './table.js';
import { tableOf } from './csv.js';
import { asked, image, truth } from '../testdata/formats.js';

const table = (name) => image().resolve(`tables/${name}`);
const attrs = { index_key: 'label', index_type: 'int' };
const { columns: values, rows } = truth.features;

test('a feature table in AnnData: the count of rows, and the columns of obs before the ones of X', async () => {
	const found = await openAnnData(table('features_anndata'), zarr.open.v3, attrs, 3);
	assert.equal(found.rows, rows);
	// ngio puts the floats in X, and the integers and the texts in obs, in the order
	// that `column-order` says.
	assert.deepEqual(
		found.columns.map((one) => [one.key, one.name, one.numeric]),
		[
			['index', 'label', true],
			['obs/phase', 'phase', false],
			['obs/neighbours', 'neighbours', true],
			['X/0', 'area', true],
			['X/1', 'DAPI_intensity_mean', true],
			['X/2', 'eccentricity', true]
		]
	);
	assert.deepEqual(new Set(found.columns.map((one) => one.name)), new Set(Object.keys(values)));
});

test('the first rows of the columns in view, with the values that ngio wrote', async () => {
	const found = await openAnnData(table('features_anndata'), zarr.open.v3, attrs, 3);
	const keys = found.columns.map((one) => one.key);
	const read = await found.read(keys);
	assert.equal(read.length, 3);
	found.columns.forEach((one) => {
		assert.deepEqual(
			read.map((row) => cell(row[one.key])),
			values[one.name].slice(0, 3).map((value) => (value === null ? 'NaN' : cell(value))),
			one.name
		);
	});
	// A missing float is NaN in X, as ngio writes it.
	assert.ok(Number.isNaN(read[2]['X/1']));
});

test('only the columns in view are read, each one time', async () => {
	const found = await openAnnData(table('features_anndata'), zarr.open.v3, attrs, 3);
	asked.length = 0;
	assert.deepEqual(await found.read(['obs/phase']), [{ 'obs/phase': 'G1' }, { 'obs/phase': 'S' }, { 'obs/phase': 'G2' }]);
	assert.ok(asked.length > 0);
	assert.ok(asked.every((path) => path.includes('/obs/phase/')), asked.join(' '));
	asked.length = 0;
	await found.read(['obs/phase']);
	assert.deepEqual(asked, []);
});

test('a table with fewer rows than the page shows: all its rows', async () => {
	const found = await openAnnData(table('features_anndata'), zarr.open.v3, attrs, 6);
	const read = await found.read(['index', 'X/0']);
	assert.deepEqual(
		read.map((row) => [Number(row.index), row['X/0']]),
		values.label.map((label, at) => [label, values.area[at]])
	);
});

test('the same table in CSV has the same first rows', async () => {
	const found = await openAnnData(table('features_anndata'), zarr.open.v3, attrs, 6);
	const read = await found.read(found.columns.map((one) => one.key));
	const store = image().store;
	const csv = tableOf(new TextDecoder().decode(await store.get('/tables/features_csv/table.csv')));
	for (const one of found.columns) {
		const other = csv.columns.find((column) => column.name === one.name);
		assert.equal(other.numeric, one.numeric, one.name);
		assert.deepEqual(
			read.map((row) => (Number.isNaN(row[one.key]) ? '' : cell(row[one.key]))),
			csv.rows.map((row) => row[other.key]),
			one.name
		);
	}
});

test('a ROI table in AnnData: its index of text, and its columns of X', async () => {
	const found = await openAnnData(table('fov_anndata'), zarr.open.v3, { index_key: 'FieldIndex', index_type: 'str' }, 6);
	assert.deepEqual([found.rows, found.columns[0].name, found.columns[0].numeric], [3, 'FieldIndex', false]);
	const read = await found.read(['index', 'X/0', 'X/3']);
	assert.deepEqual(
		read.map((row) => [row.index, row['X/0'], row['X/3']]),
		truth.fov.regions.map((one) => [one.name, one.x, one.lenX])
	);
});
