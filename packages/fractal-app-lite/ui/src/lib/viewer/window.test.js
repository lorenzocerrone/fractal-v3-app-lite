// Run with `node --test` (pixi run -e app ui-unit).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { viewTarget, viewAddress, canView, labelSwitch, numbers, corners, onScreen, canExplore, explorerAddress, explorerTable, explorerResults, isRoiTable } from './window.js';

test('what the viewer opens for a node', () => {
	const image = { type: 'image', path: 'plate.zarr/A/1/0', name: '0' };
	const label = { type: 'label', path: 'plate.zarr/A/1/0/labels/nuclei', name: 'nuclei' };
	assert.deepEqual(viewTarget(image), { path: 'plate.zarr/A/1/0', labels: null, table: null });
	assert.deepEqual(viewTarget({ type: 'plate', path: 'plate.zarr' }), { path: 'plate.zarr', labels: null, table: null });
	// A label opens its image, with the label on.
	assert.deepEqual(viewTarget(label, image), { path: 'plate.zarr/A/1/0', labels: 'nuclei', table: null });
	// Not when the image has no data, is not known, or is not an image.
	assert.deepEqual(viewTarget(label, { ...image, state: 'no_data' }), { path: label.path, labels: null, table: null });
	assert.deepEqual(viewTarget(label), { path: label.path, labels: null, table: null });
	assert.deepEqual(viewTarget(label, { type: 'well', path: 'plate.zarr/A/1' }), { path: label.path, labels: null, table: null });
	// The name is the one of the folder, which is what vizarr knows. A label that
	// is not in the folder `labels` of the image opens alone.
	assert.deepEqual(viewTarget({ ...label, name: 'Nuclei of the well' }, image), { path: image.path, labels: 'nuclei', table: null });
	for (const path of ['plate.zarr/A/1/0/masks/nuclei', 'plate.zarr/A/1/0/labels/a/b', 'plate.zarr/A/1/0/labels/', 'other.zarr/nuclei']) {
		assert.deepEqual(viewTarget({ ...label, path }, image), { path, labels: null, table: null }, path);
	}
	// An image is opened as itself, whatever it is inside.
	assert.deepEqual(viewTarget(image, { type: 'well', path: 'plate.zarr/A/1' }), { path: image.path, labels: null, table: null });
});

test('a table of an image opens its image, with its regions', () => {
	const image = { type: 'image', path: 'plate.zarr/A/1/0', name: '0' };
	const well = { type: 'well', path: 'plate.zarr/A/1', name: '1' };
	const rois = { type: 'table', path: 'plate.zarr/A/1/0/tables/nuclei_ROI_table', name: 'nuclei_ROI_table' };
	assert.deepEqual(viewTarget(rois, image), { path: image.path, labels: null, table: 'nuclei_ROI_table' });
	assert.equal(canView(rois, image), true);
	// A table of a well, of an image with no data, or not in the folder `tables`: no viewer.
	const joined = { type: 'table', path: 'plate.zarr/A/1/tables/well', name: 'well' };
	assert.equal(canView(joined, well), false);
	assert.equal(canView(rois, { ...image, state: 'no_data' }), false);
	assert.equal(canView({ ...rois, path: 'plate.zarr/A/1/0/other/t' }, image), false);
	assert.equal(canView(rois), false);
	// The others as before.
	assert.equal(canView(image), true);
	assert.equal(canView({ ...image, state: 'no_data' }), false);
	assert.equal(canView({ type: 'value', path: 'x' }), false);
});

test('the address of the page of the viewer', () => {
	assert.equal(viewAddress('demo', { path: 'plate.zarr/A/1/0' }), '/view/demo?node=plate.zarr%2FA%2F1%2F0');
	assert.equal(
		viewAddress('my screen', { path: 'plate.zarr/A/1/0', labels: 'nuclei' }),
		'/view/my%20screen?node=plate.zarr%2FA%2F1%2F0&labels=nuclei'
	);
	// What the page reads back is what was given.
	const back = new URL(viewAddress('d', { path: 'a b#1.zarr/x?/50%', labels: 'my label&1' }), 'http://h');
	assert.equal(back.searchParams.get('node'), 'a b#1.zarr/x?/50%');
	assert.equal(back.searchParams.get('labels'), 'my label&1');
	assert.equal(
		viewAddress('demo', { path: 'plate.zarr/A/1/0', table: 'nuclei_ROI_table' }),
		'/view/demo?node=plate.zarr%2FA%2F1%2F0&table=nuclei_ROI_table'
	);
});

test('what the window reads from its address, and where a point is on the screen', () => {
	assert.equal(labelSwitch('nuclei'), 'Toggle label nuclei');
	assert.deepEqual(numbers('10,20.5,-3,4e1', 4), [10, 20.5, -3, 40]);
	assert.deepEqual(numbers(' 1 , 2 , 3 ', 3), [1, 2, 3]);
	for (const text of [null, '', '1,2,3', '1,2,3,4,5', '1,2,,4', '1,2,x,4', '1,2,3,Infinity']) {
		assert.equal(numbers(text, 4), null, String(text));
	}
	assert.deepEqual(corners([10, 20, 30, 40]), [
		[10, 20],
		[40, 20],
		[40, 60],
		[10, 60]
	]);
	// The target of the camera is at the middle of the viewer, and y goes down.
	const size = { width: 1000, height: 600 };
	assert.deepEqual(onScreen([50, 50], { target: [50, 50], zoom: 0 }, size), [500, 300]);
	assert.deepEqual(onScreen([60, 45], { target: [50, 50], zoom: 2 }, size), [540, 280]);
	assert.deepEqual(onScreen([0, 0], { target: [50, 50], zoom: -1 }, size), [475, 275]);
});

test('the explorer opens a plate, a well or an image with data, by the name of the dataset', () => {
	assert.equal(canExplore({ type: 'plate', state: 'ok' }), true);
	assert.equal(canExplore({ type: 'image' }), true);
	assert.equal(canExplore({ type: 'image', state: 'no_data' }), false);
	assert.equal(canExplore({ type: 'well', ghost: true }), false);
	assert.equal(canExplore({ type: 'table' }), false);
	assert.equal(explorerAddress('my screen', 'plate.zarr/B/03'), '/explorer/#app=my+screen&node=plate.zarr%2FB%2F03');
});

test('the explorer opens a table: the tables of its name in its image, or the table of a plate', () => {
	assert.equal(
		explorerAddress('demo', 'plate.zarr/A/1/0', 'images:nuclei'),
		'/explorer/#app=demo&node=plate.zarr%2FA%2F1%2F0&table=images%3Anuclei'
	);
	const image = { type: 'image', path: 'plate.zarr/A/1/0' };
	const plate = { type: 'plate', path: 'plate.zarr' };
	const well = { type: 'well', path: 'plate.zarr/A/1' };
	assert.deepEqual(explorerTable({ type: 'table', path: 'plate.zarr/A/1/0/tables/nuclei' }, image), {
		path: 'plate.zarr/A/1/0',
		table: 'images:nuclei'
	});
	assert.deepEqual(explorerTable({ type: 'table', path: 'plate.zarr/tables/wells' }, plate), {
		path: 'plate.zarr',
		table: 'plate.zarr/tables/wells'
	});
	// The explorer shows no table of a well; a table elsewhere, or with no data, has none.
	assert.equal(explorerTable({ type: 'table', path: 'plate.zarr/A/1/tables/well_table' }, well), null);
	assert.equal(explorerTable({ type: 'table', path: 'plate.zarr/A/1/0/other/nuclei' }, image), null);
	assert.equal(explorerTable({ type: 'table', path: 'plate.zarr/A/1/0/tables/nuclei', state: 'no_data' }, image), null);
	assert.equal(explorerTable({ type: 'table', path: 'plate.zarr/A/1/0/tables/nuclei', ghost: true }, image), null);
	assert.equal(explorerTable({ type: 'table', path: 'plate.zarr/A/1/0/tables/nuclei' }, null), null);
	assert.equal(explorerTable({ type: 'image', path: 'plate.zarr/A/1/0' }, plate), null);
	// A table of regions: the explorer reads feature tables only.
	assert.equal(explorerTable({ type: 'table', path: 'plate.zarr/A/1/0/tables/nuclei_ROI_table' }, image), null);
	assert.equal(explorerTable({ type: 'table', path: 'plate.zarr/A/1/0/tables/FOV_ROI_table' }, image), null);
	assert.ok(isRoiTable('well_ROI_table') && !isRoiTable('nuclei') && !isRoiTable('roi_tables_measured'));
});

test('the results of a run: the plate, on a table that the run made, or on the list of its tables', () => {
	const plate = { type: 'plate', path: 'plate.zarr' };
	const image = { type: 'image', path: 'plate.zarr/A/1/0', parent: { path: 'plate.zarr/A/1' } };
	const nuclei = {
		type: 'table',
		path: 'plate.zarr/A/1/0/tables/nuclei',
		parent: { path: 'plate.zarr/A/1/0' },
		job_mark: { run: 'r2', job: 'j' }
	};
	assert.deepEqual(explorerResults([plate, image, nuclei], 'r2'), { path: 'plate.zarr', table: 'images:nuclei' });
	// A run that made no table: the tables of the plate, as a list.
	assert.deepEqual(explorerResults([plate, image, nuclei], 'r3'), { path: 'plate.zarr', table: null });
	// No table with data, or no plate: nothing to explore.
	assert.equal(explorerResults([plate, image, { ...nuclei, state: 'no_data' }], 'r2'), null);
	assert.equal(explorerResults([image, nuclei], 'r2'), null);
});

test('the results of a run: the table it made last, before a table of the same run made earlier', () => {
	const plate = { type: 'plate', path: 'plate.zarr' };
	const image = { type: 'image', path: 'plate.zarr/A/1/0', parent: { path: 'plate.zarr/A/1' } };
	const mark = { run: 'r', job: 'j' };
	const from = (primary, secondary = {}) => ({ primary: { path: primary }, secondary });
	const label = { type: 'label', path: 'plate.zarr/A/1/0/labels/nuclei', parent: { path: image.path }, job_mark: mark, provenance: from(image.path) };
	const table = (name, provenance) => ({ type: 'table', path: `plate.zarr/A/1/0/tables/${name}`, parent: { path: image.path }, job_mark: mark, provenance });
	// A segmentation writes the label and a table of regions; a measurement reads the label.
	const regions = table('nuclei_ROI_table', from(image.path));
	const measured = table('measured', from(image.path, { label: { path: label.path } }));
	// "a" sorts first, and is a feature table made with the label, at the depth of the regions.
	const early = table('a_counts', from(image.path));
	assert.deepEqual(explorerResults([plate, image, label, early, regions, measured], 'r'), { path: 'plate.zarr', table: 'images:measured' });
	// Two tables at the last depth, of two names: the list.
	const other = table('b_measured', from(image.path, { labels: [{ path: label.path }] }));
	assert.deepEqual(explorerResults([plate, image, label, regions, measured, other], 'r'), { path: 'plate.zarr', table: null });
	// Only a table of regions: the list, not a table the explorer cannot read.
	assert.deepEqual(explorerResults([plate, image, label, regions], 'r'), { path: 'plate.zarr', table: null });
	// A run that made the image too: the measured table (image, then label, then the
	// table) is deeper than a table read from the image alone, whatever the order.
	const made = { ...image, job_mark: mark, provenance: from('plate.zarr/A/1') };
	const counts = table('counts', from(image.path));
	for (const order of [[measured, counts, label, made], [made, label, counts, measured]]) {
		assert.deepEqual(explorerResults([plate, ...order], 'r'), { path: 'plate.zarr', table: 'images:measured' });
	}
});
