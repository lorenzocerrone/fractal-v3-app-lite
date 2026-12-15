// The explorer on a plate that the real tasks wrote (phase 1): the demo plate,
// converted by the example tasks, then segmented, measured and joined in a plate table
// by basic-analysis-tasks. And the done check of phase 5: the plate table follows the
// tables of the images, and only them.
import { expect, test } from '@playwright/test';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { DATA } from '../playwright.config.js';
import { withApp } from './app.js';
import { DATA_FOLDER, TASKS, TASKS_EXPECTED } from './fixtures/paths.js';
import { catalogueRows, clickPoint, exploreUrl, fact, heatmap, ready, sameNumbers, scatterReady } from './helpers.js';

const source = `${DATA}/${TASKS}`;
const PLATE = 'plate.zarr/tables/nuclei_plate';
const IMAGES = 'images:nuclei_features';
const expected = () => JSON.parse(readFileSync(TASKS_EXPECTED, 'utf8'));

/**
 * The wells of a heatmap that have kept objects, as polars lists them. The demo plate
 * fills 12 wells of a 96-well plate: the count of each other well is 0, and it has no
 * mean or median.
 */
function withObjects(drawn, truth) {
	for (const [well, value] of Object.entries(drawn)) if (!(well in truth.count)) expect(value, well).toBe(0);
	return Object.fromEntries(Object.entries(drawn).filter(([well]) => well in truth.count));
}

test('the catalogue: the image tables of measure_features and the plate table of plate_table', async ({ page }) => {
	await page.goto(`/#source=${source}`);
	await expect(fact(page, 'wells')).toHaveText('12');
	await expect(fact(page, 'images')).toHaveText('24');
	await expect(fact(page, 'labels')).toHaveText('nuclei');
	const rows = await catalogueRows(page);
	expect(rows.map(({ tables, ...row }) => row)).toEqual([
		{ name: 'nuclei_plate', level: 'Plate', kind: 'feature', format: 'Parquet', region: 'none', task: 'basic-analysis-tasks plate_table 0.1.0', count: 'plate.zarr', freshness: 'up to date' },
		{ name: 'nuclei_features', level: 'Image', kind: 'feature', format: 'AnnData', region: 'nuclei', task: 'basic-analysis-tasks measure_features 0.1.0', count: '24 tables', freshness: '' }
	]);
});

test('the heatmap of area by well equals polars, from the plate table and from the 24 image tables', async ({ page }) => {
	const truth = expected();
	const range = { kind: 'range', column: truth.filter.column, min: truth.filter.min, max: truth.filter.max };
	for (const table of [PLATE, IMAGES]) {
		for (const stat of ['mean', 'median', 'count']) {
			await page.goto(exploreUrl(source, table, { heat: 'area', stat }));
			await ready(page);
			await expect(page.getByTestId('all-rows')).toHaveText(String(truth.rows));
			sameNumbers(withObjects(await heatmap(page), truth.all), truth.all[stat]);

			await page.goto(exploreUrl(source, table, { heat: 'area', stat, filters: [range] }));
			await ready(page);
			await expect(page.getByTestId('kept')).toHaveText(String(truth.filter.kept));
			sameNumbers(withObjects(await heatmap(page), truth.filtered), truth.filtered[stat]);
		}
	}
	// The image tables: one read each, and the page says so.
	await expect(page.getByTestId('parts-warning')).toContainText('24 image tables');
	// The plate table is up to date: no warning.
	await page.goto(exploreUrl(source, PLATE));
	await ready(page);
	await expect(page.getByTestId('stale-warning')).toHaveCount(0);
});

test('a plate table older than an image table: out of date, and the image tables instead', async ({ page }) => {
	// As after a run that stopped between the measurement and the plate table: one image
	// table written again, with a new hash, and the plate table as it was.
	const changed = 'plate.zarr/B/2/0/tables/nuclei_features';
	await page.route(`**/${changed}/zarr.json`, async (route) => {
		const answer = await route.fetch();
		const document = await answer.json();
		document.attributes.fractal.hash = 'f'.repeat(64);
		await route.fulfill({ response: answer, json: document });
	});
	await page.goto(`/#source=${source}`);
	const plate = page.locator('[data-testid="table-group"][data-name="nuclei_plate"]');
	await expect(plate.getByTestId('freshness')).toHaveText('out of date');
	await plate.locator('summary').click();
	await expect(plate.getByTestId('table')).toContainText(
		'Out of date: of the nuclei_features tables, 1 table written again since.'
	);

	// The explorer opens it, says so, and offers the image tables.
	await plate.getByRole('link', { name: 'Explore' }).click();
	await ready(page);
	const warning = page.getByTestId('stale-warning');
	await expect(warning).toContainText('1 table written again since');
	await page.getByTestId('use-image-tables').click();
	await expect(page.getByTestId('table-picker')).toHaveValue('images:nuclei_features');
	await ready(page);
	await expect(page.getByTestId('stale-warning')).toHaveCount(0);
	await expect(page.getByTestId('parts-warning')).toContainText('24 image tables');
});

test('phase 5: a second run writes nothing, and a new segmentation makes the plate table again', async ({ request }) => {
	test.setTimeout(900_000);
	const home = resolve(DATA_FOLDER, 'rerun-home');
	rmSync(home, { recursive: true, force: true });
	// `done` counts the jobs that ran.
	const steps = (run) => Object.fromEntries(run.counts.map((step) => [step.step, { done: step.done, failed: step.failed }]));
	await withApp(request, { home }, async (app) => {
		await app.analysisDataset('rerun', { rows: 'A', columns: 2, fields: 1 });
		const first = steps(await app.run('rerun'));
		expect(first.plate_table).toEqual({ done: 1, failed: 0 });
		expect(first.measure.done).toBe(2);

		// Nothing changed: no job.
		const second = steps(await app.run('rerun'));
		for (const step of Object.values(second)) expect(step).toEqual({ done: 0, failed: 0 });

		// A new parameter of the segmentation: new labels, new tables of the images, so a
		// new plate table.
		const workflow = await app.get('/datasets/rerun/workflow');
		workflow.steps.find((step) => step.id === 'segment').parameters.min_size = 40;
		await app.put('/datasets/rerun/workflow', workflow);
		const third = steps(await app.run('rerun'));
		expect(third.segment.done).toBe(2);
		expect(third.measure.done).toBe(2);
		expect(third.plate_table).toEqual({ done: 1, failed: 0 });
	});
});

test('in the Fractal app: Explore tables on a plate, the real data service, a new address when it stops, and Explore tables on an image', async ({ page, request }) => {
	test.setTimeout(900_000);
	const built = resolve(import.meta.dirname, '../../fractal-app-lite/ui/build/index.html');
	expect(existsSync(built), 'the page of the app is not built: pixi run -e app build-ui').toBe(true);
	const home = resolve(DATA_FOLDER, 'in-app-home');
	rmSync(home, { recursive: true, force: true });
	await withApp(request, { home }, async (app) => {
		await app.analysisDataset('screen', { rows: 'A', columns: 2, fields: 1 });
		await app.run('screen');

		// The record of the plate in the page of the app has the link.
		await page.goto(`${app.url}/projects/screen?node=${encodeURIComponent('plate.zarr|')}`);
		// The address of the files of each read that is not of the app, from any window:
		// the origin of the data service and its token, the first part of the path.
		const reads = [];
		page.context().on('request', (one) => {
			const url = new URL(one.url());
			if (url.origin !== app.url && url.protocol === 'http:') reads.push(`${url.origin}/${url.pathname.split('/')[1]}`);
		});
		const addresses = () => new Set(reads).size;
		const link = page.getByTestId('open-explorer');
		await expect(link).toHaveAttribute('href', '/explorer/#app=screen&node=plate.zarr');
		const [explorer] = await Promise.all([page.waitForEvent('popup'), link.click()]);

		// The explorer asks the app where the files are: the data service, on its own
		// port, with a token. Its reads go there, and its address holds none of it.
		await expect(explorer.getByTestId('in-app')).toContainText('Dataset screen of the Fractal app, node plate.zarr');
		const plate = explorer.locator('[data-testid="table-group"][data-name="nuclei_plate"]');
		await expect(plate.getByTestId('freshness')).toHaveText('up to date');
		await plate.getByRole('link', { name: 'Explore' }).click();
		await ready(explorer);
		expect(Number(await explorer.getByTestId('all-rows').textContent())).toBeGreaterThan(0);
		expect(Object.keys(await heatmap(explorer)).length).toBeGreaterThan(0);
		expect(addresses()).toBe(1);
		expect(explorer.url()).toContain('/explorer/#app=screen&node=plate.zarr&table=plate.zarr%2Ftables%2Fnuclei_plate');
		expect(explorer.url()).not.toContain('source=');

		// A point: its object in vizarr, which reads the image through the data service
		// too. The table of measure_features has centroids, and the image no masking
		// ROI table: the box comes from the centroid.
		await clickPoint(explorer, 'kept');
		const viewer = explorer.getByTestId('viewer');
		await expect(viewer).toHaveAttribute('data-loaded', 'true', { timeout: 60_000 });
		await expect(viewer).toHaveAttribute('data-from', 'centroid');
		await expect(viewer).toHaveAttribute('data-label', 'on');
		await expect(explorer.getByTestId('object-name')).toContainText('in plate.zarr/A/');

		// The data service stops (as after 15 minutes with no request): the explorer asks
		// the app again, reads at the new address, and keeps its view.
		await explorer.getByRole('combobox', { name: 'statistic' }).selectOption('count');
		await ready(explorer);
		const counts = await heatmap(explorer);
		await app.delete('/datasets/screen/files');
		await explorer.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
		await expect.poll(addresses, { timeout: 30_000 }).toBe(2);
		await ready(explorer);
		expect(await explorer.getByRole('combobox', { name: 'statistic' }).inputValue()).toBe('count');
		sameNumbers(await heatmap(explorer), counts);

		// "Explore tables" on an image: the same window, on the tables of that image
		// alone. Its feature table is the image tables of its name, of which there is
		// one, and the image is in no well of what the explorer opened: a row names its
		// image by its path.
		const image = 'plate.zarr/A/1/0';
		await page.goto(`${app.url}/projects/screen?node=${encodeURIComponent(`${image}|`)}`);
		await expect(link).toHaveAttribute('href', `/explorer/#app=screen&node=${encodeURIComponent(image)}`);
		await link.click();
		await expect(explorer.getByTestId('in-app')).toContainText(`node ${image}`);
		await explorer.locator('[data-testid="table-group"][data-name="nuclei_features"]').getByRole('link', { name: 'Explore' }).click();
		await scatterReady(explorer);
		expect(explorer.url()).toContain('table=images%3Anuclei_features');
		await clickPoint(explorer, 'kept');
		await expect(explorer.getByTestId('object-body')).toHaveAttribute('data-state', 'found');
		await expect(viewer).toHaveAttribute('data-loaded', 'true', { timeout: 60_000 });
		await expect(viewer).toHaveAttribute('data-image', image);
		await expect(viewer).toHaveAttribute('data-from', 'centroid');
		await expect(viewer).toHaveAttribute('data-label', 'on');
	});
});
