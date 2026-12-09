// The catalogue on the demo of the app: a plate of 2 × 2 wells with two images each,
// written by the example tasks through a real run. Their tables follow a format of
// their own (`example-1`), not the ngio specification: the explorer lists them, with
// the task that wrote each, and says that it does not read them.
import { expect, test } from '@playwright/test';
import { DATA } from '../playwright.config.js';
import { DEMO } from './fixtures/paths.js';
import { catalogueRows, clearRequests, fact, requests } from './helpers.js';

const source = `${DATA}/${DEMO}`;
const wells = ['A/1', 'A/2', 'B/1', 'B/2'].map((well) => `plate.zarr/${well}`);

test.beforeEach(async ({ request }) => clearRequests(request));

test('the demo: its plate, wells and images, and the tables of the example tasks', async ({ page, request }) => {
	await page.goto(`/#source=${source}`);
	await expect(page.getByTestId('summary')).toContainText('Dataset explorer');
	await expect(fact(page, 'plates')).toHaveText('1');
	await expect(fact(page, 'wells')).toHaveText('4');
	await expect(fact(page, 'images')).toHaveText('8');
	await expect(fact(page, 'labels')).toHaveText('nuclei');
	await expect(fact(page, 'well-tables')).toHaveText('4');
	await expect(page.getByTestId('plate')).toContainText('plate.zarr (plate) · 2 × 2 layout · 4 wells · 8 images');

	const rows = await catalogueRows(page);
	expect(rows.map(({ tables, ...row }) => row)).toEqual([
		{ name: 'well', level: 'Well', kind: 'not an ngio table', format: 'example-1', region: 'none', task: 'example-tasks well_table 1.0.0', count: '4 tables', freshness: 'up to date' },
		{ name: 'nuclei', level: 'Image', kind: 'not an ngio table', format: 'example-1', region: 'none', task: 'example-tasks measure 1.0.0', count: '8 tables', freshness: '' },
		// segment writes a masking ROI table of its label in each image (ngio layout).
		{ name: 'nuclei_ROI_table', level: 'Image', kind: 'masking ROI', format: 'AnnData', region: 'nuclei', task: 'example-tasks segment 1.0.0', count: '8 tables', freshness: '' }
	]);
	expect(rows[0].tables).toEqual(wells.map((well) => `${well}/tables/well`));
	expect(rows[1].tables).toEqual(wells.flatMap((well) => [`${well}/0/tables/nuclei`, `${well}/1/tables/nuclei`]));
	await expect(page.getByTestId('open').first()).toHaveText('the explorer reads only tables that follow the ngio table specification');

	// The parameters of the step that wrote the tables.
	const group = page.locator('[data-testid="table-group"][data-name="nuclei"]');
	await group.locator('summary').click();
	await expect(group.getByTestId('table').first()).toContainText('table_name="nuclei"');

	// Not one request to the folder `fractal` of the dataset, nor to an array.
	const seen = await requests(request);
	expect(seen.filter(({ path }) => !path.endsWith('/zarr.json') && !path.endsWith('/fractal_dataset.json'))).toEqual([]);
});

test('one well of the demo', async ({ page }) => {
	await page.goto(`/#source=${source}&node=plate.zarr/B/2`);
	await expect(page.getByTestId('summary')).toContainText('Node plate.zarr/B/2');
	await expect(fact(page, 'images')).toHaveText('2');
	expect((await catalogueRows(page)).map((row) => [row.name, row.count])).toEqual([
		['well', 'plate.zarr/B/2'],
		['nuclei', '2 tables'],
		['nuclei_ROI_table', '2 tables']
	]);
});
