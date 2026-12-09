// The catalogue on the spike fixture: a plate of OME-Zarr 0.5 written by ngio, with
// Fractal blocks, served with range requests on another origin.
import { expect, test } from '@playwright/test';
import { DATA } from '../playwright.config.js';
import { SPIKE } from './fixtures/paths.js';
import { catalogueRows, clearRequests, fact, requests } from './helpers.js';

const source = `${DATA}/${SPIKE}`;
const images = ['plate.zarr/A/01/0', 'plate.zarr/A/02/0'];

test.beforeEach(async ({ request }) => clearRequests(request));

test('a link of the app opens the dataset: its plate, images and tables', async ({ page, request }) => {
	// The app writes the link with nothing encoded.
	await page.goto(`/#source=${source}`);
	await expect(page.getByTestId('summary')).toContainText('Dataset spike');
	await expect(fact(page, 'plates')).toHaveText('1');
	await expect(fact(page, 'wells')).toHaveText('2');
	await expect(fact(page, 'images')).toHaveText('2');
	await expect(fact(page, 'labels')).toHaveText('nuclei');
	await expect(page.getByTestId('plate')).toContainText('plate.zarr (spike) · 1 × 2 layout · 2 wells · 2 images');

	expect(await catalogueRows(page)).toEqual([
		{
			name: 'big_features',
			level: 'Plate',
			kind: 'feature',
			format: 'Parquet',
			region: 'none',
			task: 'spike-tasks plate_table 0.1.0',
			count: 'plate.zarr',
			freshness: 'up to date',
			tables: ['plate.zarr/tables/big_features']
		},
		{
			name: 'condition_table',
			level: 'Image',
			kind: 'condition',
			format: 'CSV',
			region: 'none',
			task: 'spike-tasks convert_init 0.1.0',
			count: '2 tables',
			freshness: '',
			tables: images.map((image) => `${image}/tables/condition_table`)
		},
		{
			name: 'nuclei_features',
			level: 'Image',
			kind: 'feature',
			format: 'AnnData',
			region: 'nuclei',
			task: 'spike-tasks measure 0.1.0',
			count: '2 tables',
			freshness: '',
			tables: images.map((image) => `${image}/tables/nuclei_features`)
		},
		{
			name: 'nuclei_ROI_table',
			level: 'Image',
			kind: 'masking ROI',
			format: 'AnnData',
			region: 'nuclei',
			task: 'spike-tasks measure 0.1.0',
			count: '2 tables',
			freshness: '',
			tables: images.map((image) => `${image}/tables/nuclei_ROI_table`)
		}
	]);

	// The parameters of the job that wrote a table.
	const plateTable = page.locator('[data-testid="table"][data-path="plate.zarr/tables/big_features"]');
	await page.getByTestId('table-group').first().locator('summary').click();
	await expect(plateTable).toContainText('table_name="big_features"');
	await expect(plateTable).toContainText('backend="parquet"');

	// The metadata only: JSON documents, and not one byte of a table or an array.
	const seen = await requests(request);
	expect(seen.length).toBeGreaterThan(10);
	const notJson = seen.filter(({ path }) => !path.endsWith('/zarr.json') && !path.endsWith('/fractal_dataset.json'));
	expect(notJson).toEqual([]);
	expect(seen.filter(({ path }) => path.includes('/labels/nuclei'))).toEqual([]);
});

test('each ROI table links to the ROI viewer on its image', async ({ page }) => {
	await page.goto(`/#source=${source}`);
	const group = page.locator('[data-testid="table-group"][data-name="nuclei_ROI_table"]');
	await expect(group.getByTestId('open')).toHaveText('ROI viewer: one link per image, below');
	await group.locator('summary').click();
	const links = await group.getByRole('link', { name: 'ROI viewer' }).evaluateAll((all) => all.map((one) => one.getAttribute('href')));
	expect(links.map((href) => Object.fromEntries(new URLSearchParams(href.split('#')[1])))).toEqual(
		images.map((image) => ({ source, image, table: 'nuclei_ROI_table' }))
	);
	expect(links.every((href) => href.startsWith('/roi-viewer/#'))).toBe(true);
});

test('the form opens one plate, then one image, and the URL follows', async ({ page }) => {
	await page.goto('/');
	await page.getByLabel('Data URL').fill(source);
	await page.getByLabel('Node (optional)').fill('plate.zarr');
	await page.getByRole('button', { name: 'Open' }).click();
	await expect(page.getByTestId('summary')).toContainText('Node plate.zarr');
	expect((await catalogueRows(page)).map((row) => row.name)).toEqual(['big_features', 'condition_table', 'nuclei_features', 'nuclei_ROI_table']);
	expect(new URL(page.url()).hash).toBe(`#${new URLSearchParams({ source, node: 'plate.zarr' })}`);

	await page.getByLabel('Node (optional)').fill('plate.zarr/A/02/0');
	await page.getByRole('button', { name: 'Open' }).click();
	await expect(page.getByTestId('summary')).toContainText('Node plate.zarr/A/02/0');
	await expect(fact(page, 'images')).toHaveText('1');
	const rows = await catalogueRows(page);
	expect(rows.map((row) => [row.name, row.count])).toEqual([
		['condition_table', 'plate.zarr/A/02/0'],
		['nuclei_features', 'plate.zarr/A/02/0'],
		['nuclei_ROI_table', 'plate.zarr/A/02/0']
	]);
	// A table of one image has its link to the ROI viewer in its row.
	await expect(page.locator('[data-testid="table-group"][data-name="nuclei_ROI_table"]').getByTestId('open')).toHaveText('ROI viewer');

	// Back goes to the plate again.
	await page.goBack();
	await expect(page.getByTestId('summary')).toContainText('Node plate.zarr');
});

test('a node with no Fractal block is an error that names it', async ({ page }) => {
	await page.route('**/spike/plate.zarr/A/02/0/zarr.json', async (route) => {
		const answer = await route.fetch();
		const document = await answer.json();
		delete document.attributes.fractal;
		await route.fulfill({ response: answer, json: document });
	});
	await page.goto(`/#source=${source}`);
	await expect(page.getByTestId('error')).toHaveText(
		'plate.zarr/A/02/0 has no Fractal block (the key "fractal" in the attributes of its zarr.json). The explorer reads only data that Fractal v3 wrote.'
	);
	await expect(page.getByTestId('catalogue')).toHaveCount(0);
});

test('a URL with no dataset, and a server that is gone, say what to do', async ({ page }) => {
	await page.goto(`/#source=${DATA}/nothing-here`);
	await expect(page.getByTestId('error')).toContainText('fractal_dataset.json is not in the dataset (404');

	// No server on this port: as after the data service of the app stopped.
	await page.goto(`/#source=http://127.0.0.1:9/token`);
	await expect(page.getByTestId('error')).toContainText('cannot be reached');
	await expect(page.getByTestId('error')).toContainText('open the explorer again from there');
});
