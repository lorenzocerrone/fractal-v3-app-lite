// The reader of ROI tables on one ROI table and one masking ROI table that ngio
// wrote in AnnData, in Parquet and in CSV: the three formats give the same regions.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readRoiTable } from './rois.js';
import { image, truth } from '../testdata/formats.js';

for (const [table, type, region] of [
	['fov', 'roi_table', null],
	['masking', 'masking_roi_table', '../labels/nuclei']
]) {
	for (const format of truth.formats) {
		test(`a ${type} in ${format}: the regions that ngio wrote`, async () => {
			const found = await readRoiTable(image(), `${table}_${format}`);
			assert.equal(found.type, type);
			assert.equal(found.region, region);
			assert.equal(found.indexName, truth[table].index);
			assert.deepEqual(found.regions, truth[table].regions);
		});
	}
}

test('a feature table is refused in each format, and a table that is not there', async () => {
	for (const format of truth.formats) {
		await assert.rejects(readRoiTable(image(), `features_${format}`), /is a feature_table, not a ROI table/);
	}
	await assert.rejects(readRoiTable(image(), 'nothing'), /The image has no table nothing/);
});
