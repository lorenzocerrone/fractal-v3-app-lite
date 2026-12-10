import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { NOT_NGIO, describeTable, groupTables, regionName } from 'explorer-core/lib/catalogue/tables.js';

const spike = JSON.parse(readFileSync(new URL('./testdata/spike.json', import.meta.url), 'utf8'));
const attributes = (path) => spike[`${path}/zarr.json`].attributes;

test('a masking ROI table of an image, as ngio writes it', () => {
	const kind = describeTable(attributes('plate.zarr/A/01/0/tables/nuclei_ROI_table'), 'image');
	assert.deepEqual(
		{ ...kind },
		{
			ngio: true,
			type: 'masking_roi_table',
			kind: 'masking ROI',
			format: 'AnnData',
			region: 'nuclei',
			indexKey: 'label',
			roi: true,
			explorable: false,
			note: ''
		}
	);
});

test('a feature table of an image and of a plate', () => {
	const image = describeTable(attributes('plate.zarr/A/01/0/tables/nuclei_features'), 'image');
	assert.equal(image.kind, 'feature');
	assert.equal(image.explorable, true);
	assert.equal(image.region, 'nuclei');
	const plate = describeTable(attributes('plate.zarr/tables/big_features'), 'plate');
	assert.equal(plate.format, 'Parquet');
	assert.equal(plate.region, null);
	assert.equal(plate.explorable, true);
});

test('the region of a plate table is ignored, as ngio can write a wrong one', () => {
	const kind = describeTable({ ...attributes('plate.zarr/tables/big_features'), region: { path: '../labels/nuclei' } }, 'plate');
	assert.equal(kind.region, null);
	assert.match(kind.note, /region \(nuclei\) is ignored/);
});

test('a table of the example tasks is not an ngio table', () => {
	const kind = describeTable({ table: { version: 'example-1', columns: ['label', 'area'] } }, 'well');
	assert.equal(kind.ngio, false);
	assert.equal(kind.kind, NOT_NGIO);
	assert.equal(kind.format, 'example-1');
	assert.equal(kind.explorable, false);
});

test('a region is a path or nothing', () => {
	assert.equal(regionName({ path: '../labels/cells' }), 'cells');
	assert.equal(regionName(null), null);
	assert.equal(regionName({}), null);
});

test('tables of the same name, kind and task are one group, plate tables first', () => {
	const table = (level, name, parent, region = null) => ({ level, name, parent, region, kind: 'feature', format: 'AnnData', task: { label: 'pkg measure' } });
	const groups = groupTables([
		table('image', 'f', 'p/A/01/0', 'nuclei'),
		table('image', 'f', 'p/A/02/0', 'nuclei'),
		table('plate', 'big', 'p'),
		table('image', 'f', 'p/A/03/0', 'cells')
	]);
	assert.deepEqual(
		groups.map((group) => [group.level, group.name, group.tables.length, group.regions, group.task]),
		[
			['plate', 'big', 1, [], 'pkg measure'],
			['image', 'f', 3, ['nuclei', 'cells'], 'pkg measure']
		]
	);
});
