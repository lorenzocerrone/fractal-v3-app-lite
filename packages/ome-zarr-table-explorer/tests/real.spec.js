// The explorer on a small copy of a real plate of OME-Zarr 0.4 (Fractal v2 data): its
// tables carry `fractal_table_version`, not ngio's `backend`; the regions of its feature
// tables have two forms; its images have 236 features in AnnData, in Zarr v2 with Blosc.
// Local only: OME_EXPLORER_REAL_DATA names the plate (tests/real.setup.js).
import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DATA } from '../playwright.config.js';
import { DATA_FOLDER, REAL, REAL_EXPECTED, REAL_OBJECT, REAL_TABLE, REAL_VIEW } from './fixtures/paths.js';
import { catalogueRows, clickPoint, exploreAt, fact, heatmap, ready, sameNumbers, scatterReady, urlView } from './helpers.js';

const source = `${DATA}/${REAL}`;
const explore = (table, view = null) => exploreAt(source, 'plate.zarr', table, view);

test.skip(!process.env.OME_EXPLORER_REAL_DATA, 'OME_EXPLORER_REAL_DATA names no plate');

test('the catalogue of a plate of Fractal v2: its tables are ngio tables, in AnnData', async ({ page }) => {
	await page.goto(`/#${new URLSearchParams({ source, node: 'plate.zarr' })}`);
	await expect(fact(page, 'ome-zarr')).toHaveText('0.4');
	await expect(fact(page, 'wells')).toHaveText('4');
	await expect(fact(page, 'images')).toHaveText('4');
	const rows = await catalogueRows(page);
	expect(rows.map(({ name, level, kind, format, region, count }) => [name, level, kind, format, region, count])).toEqual([
		[REAL_TABLE, 'Plate', 'feature', 'Parquet', 'none', 'plate.zarr'],
		['FOV_ROI_table', 'Image', 'ROI', 'AnnData', 'none', '4 tables'],
		['nuclei_measurements_apx', 'Image', 'feature', 'AnnData', 'nuclei', '4 tables'],
		['nuclei_measurements_scmultiplex', 'Image', 'feature', 'AnnData', 'nuclei', '4 tables'],
		['nuclei_ROI_table', 'Image', 'masking ROI', 'AnnData', 'nuclei', '4 tables'],
		['well_ROI_table', 'Image', 'ROI', 'AnnData', 'none', '4 tables']
	]);
});

test('the heatmap of the area equals what polars computes, from the plate table and from the 4 image tables', async ({ page }) => {
	const truth = JSON.parse(readFileSync(REAL_EXPECTED, 'utf8'));
	const { feature, filter } = REAL_VIEW;
	const range = { kind: 'range', ...filter };
	for (const table of [`plate.zarr/tables/${REAL_TABLE}`, `images:${REAL_TABLE}`]) {
		for (const stat of ['mean', 'median', 'count']) {
			await page.goto(explore(table, { heat: feature, stat }));
			await ready(page);
			await expect(page.getByTestId('all-rows')).toHaveText(truth.rows.toLocaleString('en-US'));
			sameNumbers(await heatmap(page).then((all) => Object.fromEntries(Object.entries(all).filter(([well]) => well in truth.all.count))), truth.all[stat]);

			await page.goto(explore(table, { heat: feature, stat, filters: [range] }));
			await ready(page);
			await expect(page.getByTestId('kept')).toHaveText(truth.filter.kept.toLocaleString('en-US'));
			sameNumbers(await heatmap(page).then((all) => Object.fromEntries(Object.entries(all).filter(([well]) => well in truth.filtered.count))), truth.filtered[stat]);
		}
	}
});

test('a click on the largest nucleus of an image opens it, with the box of nuclei_ROI_table', async ({ page }) => {
	const object = JSON.parse(readFileSync(resolve(DATA_FOLDER, 'real-object.json'), 'utf8'));
	const { row, column, image, feature } = REAL_OBJECT;
	const path = `plate.zarr/${row}/${column}/${image}`;
	await page.goto(explore(`${path}/tables/${REAL_TABLE}`, { x: feature, y: 'nuclei_Morphology_centroid-0' }));
	await scatterReady(page);
	await clickPoint(page, 'kept', object.value);
	await expect.poll(() => urlView(page).object).toBeGreaterThanOrEqual(0);
	await expect(page.getByTestId('object-name')).toHaveText(`nuclei ${object.label} in ${path}`);
	const viewer = page.getByTestId('viewer');
	await expect(viewer).toHaveAttribute('data-loaded', 'true', { timeout: 60_000 });
	await expect(viewer).toHaveAttribute('data-from', 'masking');
	await expect(viewer).toHaveAttribute('data-label', 'on');
	await expect
		.poll(async () => {
			const box = JSON.parse((await viewer.getAttribute('data-box')) || '{}');
			return Object.keys(object.box).every((key) => Math.abs(box[key] - object.box[key]) < 1e-3);
		})
		.toBe(true);
});
