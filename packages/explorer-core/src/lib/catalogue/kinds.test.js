import assert from 'node:assert/strict';
import { test } from 'node:test';
import { describeTable } from './tables.js';

// The attributes of tables that the tasks of Fractal v2 wrote (an OME-Zarr 0.4 plate of
// the Fractal demos): `fractal_table_version`, no `backend`, AnnData.
const V2 = {
	feature: {
		'encoding-type': 'anndata',
		'encoding-version': '0.1.0',
		fractal_table_version: '1',
		instance_key: 'label',
		region: { path: '../nuclei' },
		type: 'feature_table'
	},
	masking: {
		'encoding-type': 'anndata',
		'encoding-version': '0.1.0',
		fractal_table_version: '1',
		instance_key: 'label',
		region: { path: '../labels/nuclei' },
		type: 'masking_roi_table'
	},
	roi: { 'encoding-type': 'anndata', 'encoding-version': '0.1.0', fractal_table_version: '1', type: 'roi_table' }
};

test('the tables of Fractal v2: ngio tables in AnnData', () => {
	const feature = describeTable(V2.feature, 'image');
	assert.equal(feature.ngio, true);
	assert.equal(feature.kind, 'feature');
	assert.equal(feature.format, 'AnnData');
	assert.equal(feature.explorable, true);
	// A region of another form (`../nuclei`, not `../labels/nuclei`): its last name.
	assert.equal(feature.region, 'nuclei');
	const masking = describeTable(V2.masking, 'image');
	assert.deepEqual([masking.kind, masking.region, masking.roi], ['masking ROI', 'nuclei', true]);
	const roi = describeTable(V2.roi, 'image');
	assert.deepEqual([roi.kind, roi.region, roi.roi, roi.explorable], ['ROI', null, true, false]);
});

test('a table with a type and no mark of ngio or of Fractal v2 is not an ngio table', () => {
	const kind = describeTable({ 'encoding-type': 'anndata', type: 'feature_table' }, 'image');
	assert.equal(kind.ngio, false);
});
