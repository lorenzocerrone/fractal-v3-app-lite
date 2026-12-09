// The explorer on a plate that the real tasks wrote (phase 1): the demo plate,
// converted by the example tasks, then segmented, measured and joined in a plate table
// by basic-analysis-tasks. And the done check of phase 5: the plate table follows the
// tables of the images, and only them.
import { expect, test } from '@playwright/test';
import { readFileSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { DATA } from '../playwright.config.js';
import { withApp } from './app.js';
import { DATA_FOLDER, TASKS, TASKS_EXPECTED } from './fixtures/paths.js';
import { catalogueRows, exploreUrl, fact, heatmap, ready, sameNumbers } from './helpers.js';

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
		{ name: 'nuclei_plate', level: 'Plate', kind: 'feature', format: 'Parquet', region: 'none', task: 'basic-analysis-tasks plate_table 0.1.0', count: 'plate.zarr' },
		{ name: 'nuclei_features', level: 'Image', kind: 'feature', format: 'AnnData', region: 'nuclei', task: 'basic-analysis-tasks measure_features 0.1.0', count: '24 tables' }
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
});

test('phase 5: a second run writes nothing, and a new segmentation makes the plate table again', async ({ request }) => {
	test.setTimeout(900_000);
	const home = resolve(DATA_FOLDER, 'rerun-home');
	rmSync(home, { recursive: true, force: true });
	// `done` counts the jobs that ran.
	const steps = (run) => Object.fromEntries(run.counts.map((step) => [step.step, { done: step.done, failed: step.failed }]));
	await withApp(request, { home, port: 8770 }, async (app) => {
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
