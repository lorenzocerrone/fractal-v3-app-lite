import assert from 'node:assert/strict';
import { test } from 'node:test';
import { around, cameraOn, centroidBox, imageOf, labelOf, levelZero, locatingColumns, maskingTable, planeOf, roiBox } from './locate.js';
import { IMAGE, columnNumber } from './tables/index.js';
import { tableSpec } from './view.js';

// One plate, two wells, an image in each with the label nuclei; per image a feature
// table and a masking ROI table; a plate table made from the two feature tables.
const image = (path) => ({ path, type: 'image', parent: path.split('/').slice(0, -1).join('/'), labels: ['nuclei'] });
const table = (parent, name, extra) => ({ path: `${parent}/tables/${name}`, name, parent, level: 'image', region: 'nuclei', ...extra });
const catalogue = {
	wells: [
		{ path: 'plate.zarr/C/02', parent: 'plate.zarr', row: 'C', column: '02', images: ['plate.zarr/C/02/0'] },
		{ path: 'plate.zarr/C/03', parent: 'plate.zarr', row: 'C', column: '03', images: ['plate.zarr/C/03/0'] }
	],
	images: [image('plate.zarr/C/02/0'), image('plate.zarr/C/03/0')],
	tables: [
		table('plate.zarr/C/02/0', 'nuclei_features', { type: 'feature_table' }),
		table('plate.zarr/C/02/0', 'nuclei_ROI_table', { type: 'masking_roi_table' }),
		table('plate.zarr/C/03/0', 'nuclei_features', { type: 'feature_table' }),
		{
			path: 'plate.zarr/tables/nuclei_plate',
			name: 'nuclei_plate',
			parent: 'plate.zarr',
			level: 'plate',
			region: null,
			type: 'feature_table',
			fractal: { provenance: { secondary: { tables: [{ path: 'plate.zarr/C/02/0/tables/nuclei_features' }, { path: 'plate.zarr/C/03/0/tables/nuclei_features' }] } } }
		}
	]
};

test('the columns that find an object, of those the table has, and the path of the image that a row carries', () => {
	const columns = ['label', 'row', 'column', 'area', 'centroid_x', 'centroid_y', 'feat'].map((name) => ({ name }));
	assert.deepEqual(locatingColumns(columns, 'label'), ['label', 'row', 'column', 'centroid_x', 'centroid_y', 'area', IMAGE]);
});

test('the image of a row: of its table, or of its place in the plate; a number of a column is a column', () => {
	assert.equal(imageOf(catalogue, 'plate.zarr/C/03/0/tables/nuclei_features', {}), 'plate.zarr/C/03/0');
	assert.equal(imageOf(catalogue, 'plate.zarr/tables/nuclei_plate', { row: 'C', column: 3, path_in_well: '0' }), 'plate.zarr/C/03/0');
	assert.equal(imageOf(catalogue, 'images:nuclei_features', { row: 'C', column: 2, path_in_well: '0' }), 'plate.zarr/C/02/0');
	assert.equal(imageOf(catalogue, 'plate.zarr/tables/nuclei_plate', { row: 'D', column: 3, path_in_well: '0' }), null);
	assert.equal(imageOf(catalogue, 'plate.zarr/tables/nuclei_plate', { row: 'C', column: 3, path_in_well: '9' }), null);
});

// What a row of table `at` of a spec carries, as the table reader joins it
// (tables/index.js): the path of its image, and its place, empty with none.
const carried = (spec, at) => {
	const { image, place } = spec.tables[at];
	return { [IMAGE]: image, row: place?.row ?? '', column: columnNumber(place?.column ?? ''), path_in_well: place?.path_in_well ?? '' };
};
const explorable = (parent) => table(parent, 'nuclei_features', { type: 'feature_table', explorable: true, format: 'AnnData' });
/** A catalogue of images that are in no well: plain images, or a node opened below its plate. */
const noWell = (...paths) => ({ source: 'http://h/t', wells: [], images: paths.map(image), tables: paths.map(explorable) });

test('the image tables of an image in no well: the row names its image by its path, with no place', () => {
	const one = noWell('plate.zarr/C/02/0');
	const spec = tableSpec(one, 'images:nuclei_features');
	assert.equal(spec.tables[0].place, undefined);
	assert.equal(imageOf(one, 'images:nuclei_features', carried(spec, 0)), 'plate.zarr/C/02/0');
	assert.equal(labelOf(one, 'images:nuclei_features', 'plate.zarr/C/02/0'), 'nuclei');
});

test('the image tables of two images in no well: each row names its own image', () => {
	const two = noWell('first.zarr', 'folder/second.zarr');
	const spec = tableSpec(two, 'images:nuclei_features');
	assert.equal(imageOf(two, 'images:nuclei_features', carried(spec, 0)), 'first.zarr');
	assert.equal(imageOf(two, 'images:nuclei_features', carried(spec, 1)), 'folder/second.zarr');
});

test('the path of the image comes first, then the place; a row that names no image of the node has none', () => {
	const inWells = { ...catalogue, source: 'http://h/t', tables: catalogue.tables.map((one) => (one.type === 'feature_table' && one.level === 'image' ? { ...one, explorable: true, format: 'AnnData' } : one)) };
	const spec = tableSpec(inWells, 'images:nuclei_features');
	assert.deepEqual(carried(spec, 1), { [IMAGE]: 'plate.zarr/C/03/0', row: 'C', column: 3, path_in_well: '0' });
	assert.equal(imageOf(inWells, 'images:nuclei_features', carried(spec, 1)), 'plate.zarr/C/03/0');
	// A plate table has the place only.
	assert.equal(imageOf(inWells, 'plate.zarr/tables/nuclei_plate', { row: 'C', column: 2, path_in_well: '0' }), 'plate.zarr/C/02/0');
	// A path that is no image of the catalogue: the place, when the row has one.
	assert.equal(imageOf(inWells, 'images:nuclei_features', { [IMAGE]: 'gone.zarr', row: 'C', column: 2, path_in_well: '0' }), 'plate.zarr/C/02/0');
	assert.equal(imageOf(inWells, 'images:nuclei_features', { [IMAGE]: 'gone.zarr', row: '', column: null, path_in_well: '' }), null);
	assert.equal(imageOf(noWell('first.zarr'), 'images:nuclei_features', { row: '', column: null, path_in_well: '' }), null);
});

test('the label: the region of the image table; for a plate table, of the tables it was made from', () => {
	assert.equal(labelOf(catalogue, 'plate.zarr/C/03/0/tables/nuclei_features', 'plate.zarr/C/03/0'), 'nuclei');
	assert.equal(labelOf(catalogue, 'images:nuclei_features', 'plate.zarr/C/03/0'), 'nuclei');
	assert.equal(labelOf(catalogue, 'plate.zarr/tables/nuclei_plate', 'plate.zarr/C/03/0'), 'nuclei');
	assert.equal(maskingTable(catalogue, 'plate.zarr/C/02/0', 'nuclei')?.name, 'nuclei_ROI_table');
	assert.equal(maskingTable(catalogue, 'plate.zarr/C/03/0', 'nuclei'), null);
});

test('a box from a centroid and an area, or a volume; none with no centroid', () => {
	const flat = centroidBox({ centroid_x: 10, centroid_y: 20, area: Math.PI * 9 });
	assert.deepEqual(flat, { x: 7, y: 17, lenX: 6, lenY: 6 });
	const ball = centroidBox({ centroid_x: 10, centroid_y: 20, centroid_z: 1, area: (4 / 3) * Math.PI * 8 });
	assert.ok(Math.abs(ball.lenX - 4) < 1e-9);
	assert.equal(ball.z, 1);
	assert.deepEqual(centroidBox({ centroid_x: 10, centroid_y: 20 }), { x: 10, y: 20, lenX: 0, lenY: 0 });
	assert.equal(centroidBox({ area: 3 }), null);
});

test('a box from the row of a label in a masking ROI table', () => {
	const rows = {
		label: { codes: [0, 1], labels: ['1', '2'] },
		x_micrometer: [1, 5],
		y_micrometer: [2, 6],
		len_x_micrometer: [3, 7],
		len_y_micrometer: [4, 8]
	};
	assert.deepEqual(roiBox(rows, 'label', 2), { x: 5, y: 6, lenX: 7, lenY: 8 });
	assert.deepEqual(roiBox({ ...rows, label: Int32Array.of(1, 2) }, 'label', 1), { x: 1, y: 2, lenX: 3, lenY: 4 });
	assert.equal(roiBox(rows, 'label', 3), null);
});

test('the camera: around the object, at least 40 micrometres, the box in the middle', () => {
	assert.deepEqual(around({ x: 0, y: 0, lenX: 4, lenY: 2 }), { x: -18, y: -19, lenX: 40, lenY: 40 });
	assert.deepEqual(around({ x: 0, y: 0, lenX: 20, lenY: 10 }), { x: -20, y: -25, lenX: 60, lenY: 60 });
	assert.deepEqual(cameraOn({ x: 0, y: 0, lenX: 100, lenY: 50 }, { width: 400, height: 400 }), { target: [50, 25], zoom: 2 });
});

test('the plane of a place in z: the nearest one; none in an image with no z', () => {
	const image = levelZero({ ome: { multiscales: [{ axes: [{ name: 'c' }, { name: 'z' }, { name: 'y' }, { name: 'x' }], datasets: [{ coordinateTransformations: [{ type: 'scale', scale: [1, 2, 0.65, 0.65] }] }] }] } });
	assert.deepEqual(image, { axes: ['c', 'z', 'y', 'x'], scale: [1, 2, 0.65, 0.65] });
	// A centroid: plane k at 2k micrometres.
	assert.equal(planeOf({ z: 5.2 }, image, 9), 3);
	assert.equal(planeOf({ z: 4.8 }, image, 9), 2);
	assert.equal(planeOf({ z: 100 }, image, 9), 8);
	// A box of a ROI table: one plane, plane 2, spans 4 to 6.
	assert.equal(planeOf({ zRange: [4, 6] }, image, 9), 2);
	assert.equal(planeOf({ zRange: [4, 10] }, image, 9), 3);
	assert.equal(planeOf({ z: 5 }, { axes: ['y', 'x'], scale: [1, 1] }, 1), null);
	assert.equal(planeOf({}, image, 9), null);
});
