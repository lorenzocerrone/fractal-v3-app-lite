// The explorer of plain OME-Zarr on the plain fixture, in 0.4 (Zarr v2) and in 0.5
// (Zarr v3): no Fractal block, no fractal_dataset.json. The done check of phase B of
// docs/explorer-v2.md: the catalogue lists the plate, wells, images and tables; the
// heatmap equals what polars computes; a click on a point opens its object with the box
// of its masking ROI table.
import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { DATA } from '../playwright.config.js';
import { VERSIONS, plainExpected, plainFolder } from './fixtures/paths.js';
import { byCondition, catalogueRows, clickPoint, exploreAt, fact, heatmap, ready, sameNumbers, scatterReady, urlView } from './helpers.js';

const PLATE = 'plate.zarr/tables/big_features';
const IMAGES = 'images:nuclei_features';
const PIX = 0.65;
// (y, x, height, width) in pixels, of labels 1 to 4: BOXES of the fixture.
const BOXES = [
	[100, 120, 80, 60],
	[400, 600, 50, 150],
	[700, 200, 120, 120],
	[850, 850, 40, 40]
];
const boxOf = (label) => {
	const [y, x, h, w] = BOXES[label - 1];
	return { x: x * PIX, y: y * PIX, lenX: w * PIX, lenY: h * PIX };
};
const near = (a, b) => Object.keys(b).every((key) => Math.abs(a[key] - b[key]) < 1e-3);

for (const version of VERSIONS) {
	const source = `${DATA}/${plainFolder(version)}`;
	const explore = (table, view = null) => exploreAt(source, 'plate.zarr', table, view);
	const expected = () => JSON.parse(readFileSync(plainExpected(version), 'utf8'));
	const conditionFormat = version === '0.4' ? 'AnnData' : 'Parquet';

	test.describe(`OME-Zarr ${version}`, () => {
		test('the URL of the plate opens its wells, images and tables; no task, no Fractal block', async ({ page }) => {
			await page.goto('/');
			await page.getByTestId('address').fill(`${source}/plate.zarr/`);
			await page.getByRole('button', { name: 'Open' }).click();
			await expect(fact(page, 'ome-zarr')).toHaveText(version);
			await expect(fact(page, 'wells')).toHaveText('2');
			await expect(fact(page, 'images')).toHaveText('2');
			await expect(fact(page, 'labels')).toHaveText('nuclei');
			const address = new URLSearchParams(new URL(page.url()).hash.slice(1));
			expect([address.get('source'), address.get('node')]).toEqual([source, 'plate.zarr']);

			const rows = await catalogueRows(page);
			expect(rows.map(({ name, level, kind, format, region, task, count }) => [name, level, kind, format, region, task, count])).toEqual([
				['big_features', 'Plate', 'feature', 'Parquet', 'none', '', 'plate.zarr'],
				['condition_table', 'Image', 'condition', conditionFormat, 'none', '', '2 tables'],
				['nuclei_features', 'Image', 'feature', 'AnnData', 'nuclei', '', '2 tables'],
				['nuclei_ROI_table', 'Image', 'masking ROI', 'AnnData', 'nuclei', '', '2 tables']
			]);
			await expect(page.getByRole('columnheader', { name: 'Written by' })).toHaveCount(0);
			await expect(page.getByTestId('freshness')).toHaveCount(0);
		});

		test('the heatmap of the plate table equals what polars computes: mean, median and count, with and with no filter', async ({ page }) => {
			const truth = expected();
			const range = { kind: 'range', column: truth.filter.column, min: truth.filter.min, max: truth.filter.max };
			for (const stat of ['mean', 'median', 'count']) {
				await page.goto(explore(PLATE, { heat: 'feat_0', stat }));
				await ready(page);
				await expect(page.getByTestId('all-rows')).toHaveText(truth.rows.toLocaleString('en-US'));
				sameNumbers(await heatmap(page), truth.all[stat]);

				await page.goto(explore(PLATE, { heat: 'feat_0', stat, filters: [range] }));
				await ready(page);
				await expect(page.getByTestId('kept')).toHaveText(truth.filter.kept.toLocaleString('en-US'));
				const drawn = await heatmap(page);
				if (stat === 'count') for (const well of Object.keys(drawn)) if (!(well in truth.filtered.count)) expect(drawn[well]).toBe(0);
				sameNumbers(
					stat === 'count' ? Object.fromEntries(Object.entries(drawn).filter(([well]) => well in truth.filtered.count)) : drawn,
					truth.filtered[stat]
				);
			}
		});

		test(`the conditions, from condition tables in ${conditionFormat}: the table by condition equals polars`, async ({ page }) => {
			const truth = expected();
			const range = { kind: 'range', column: truth.filter.column, min: truth.filter.min, max: truth.filter.max };
			const round = (value) => String(Number(value.toPrecision(4)));
			for (const stat of ['mean', 'count']) {
				await page.goto(explore(PLATE, { heat: 'feat_0', stat, filters: [range] }));
				await ready(page);
				const shown = await byCondition(page);
				const wanted = truth.conditions.filtered;
				expect(shown.map((one) => one.label)).toEqual(['DMSO', 'drug A, drug B', '(none)']);
				for (const one of shown) {
					expect(one.rows, one.label).toBe(wanted.count[one.label]);
					const value = wanted[stat][one.label];
					expect(one.value, `${stat} of ${one.label}`).toBe(stat === 'count' ? value.toLocaleString('en-US') : round(value));
				}
			}
			await expect(page.getByTestId('several')).toContainText('1 image has more than one value of a condition');

			// The image tables, joined with their wells, have the same conditions.
			await page.goto(explore(IMAGES, { by: 'dose' }));
			await ready(page);
			await expect(page.getByTestId('all-rows')).toHaveText('8');
			expect((await byCondition(page)).map(({ label, rows }) => [label, rows])).toEqual([
				['0', 4],
				['10', 4]
			]);
		});

		test('a click on a point opens its object: the image, the label on, the box of its masking ROI table', async ({ page }) => {
			await page.goto(explore('plate.zarr/A/02/0/tables/nuclei_features', { x: 'area', y: 'DAPI_intensity_mean' }));
			await scatterReady(page);
			// Label 3 has the largest area: 120 × 120 pixels.
			await clickPoint(page, 'kept', 120 * 120 * PIX * PIX);
			await expect.poll(() => urlView(page).object).toBe(2);
			await expect(page.getByTestId('object-name')).toHaveText('nuclei 3 in plate.zarr/A/02/0');
			const viewer = page.getByTestId('viewer');
			await expect(viewer).toHaveAttribute('data-loaded', 'true', { timeout: 60_000 });
			await expect(viewer).toHaveAttribute('data-from', 'masking');
			await expect(viewer).toHaveAttribute('data-label', 'on');
			await expect.poll(async () => near(JSON.parse((await viewer.getAttribute('data-box')) || '{}'), boxOf(3))).toBe(true);
			await expect
				.poll(async () => {
					const view = JSON.parse((await viewer.getAttribute('data-view')) || 'null');
					const box = boxOf(3);
					return view && Math.hypot(view.target[0] - (box.x + box.lenX / 2), view.target[1] - (box.y + box.lenY / 2)) < 0.5;
				})
				.toBe(true);
		});

		test('an image opened by itself: a click on a point of its table opens its object, with no well to place it', async ({ page }) => {
			// The image, and not its plate: the catalogue has no well, and the page reads
			// the table as the image tables of its name, of which there is one.
			await page.goto(`/#${new URLSearchParams({ source, node: 'plate.zarr/A/02/0' })}`);
			await expect(fact(page, 'images')).toHaveText('1');
			await page.locator('[data-testid="table-group"][data-name="nuclei_features"]').getByRole('link', { name: 'Explore' }).click();
			await scatterReady(page);
			expect(new URLSearchParams(new URL(page.url()).hash.slice(1)).get('table')).toBe(IMAGES);
			await expect(page.getByTestId('all-rows')).toHaveText('4');
			// Label 3 has the largest area: 120 × 120 pixels.
			await clickPoint(page, 'kept', 120 * 120 * PIX * PIX);
			await expect.poll(() => urlView(page).object).toBe(2);
			await expect(page.getByTestId('object-body')).toHaveAttribute('data-state', 'found');
			await expect(page.getByTestId('object-name')).toHaveText('nuclei 3 in plate.zarr/A/02/0');
			const viewer = page.getByTestId('viewer');
			await expect(viewer).toHaveAttribute('data-loaded', 'true', { timeout: 60_000 });
			await expect(viewer).toHaveAttribute('data-image', 'plate.zarr/A/02/0');
			await expect(viewer).toHaveAttribute('data-from', 'masking');
			await expect(viewer).toHaveAttribute('data-label', 'on');
			await expect.poll(async () => near(JSON.parse((await viewer.getAttribute('data-box')) || '{}'), boxOf(3))).toBe(true);
		});

		test('a row of the plate table in a well that the plate does not hold names no image, and the page says so', async ({ page }) => {
			// The plate table has rows in 384 wells, and the plate two of them.
			await page.goto(explore(PLATE, { x: 'feat_0', y: 'feat_1', filters: [{ kind: 'values', column: 'well', values: ['B01'] }] }));
			await ready(page);
			await clickPoint(page, 'kept');
			await expect(page.getByTestId('object-body')).toHaveAttribute('data-state', 'no image');
			await expect(page.getByTestId('object-no-image')).toBeVisible();
			await expect(page.getByTestId('viewer')).toHaveCount(0);
		});

		test('the tree: a label shows over its image; its record has no Fractal block, and does not ask for one', async ({ page }) => {
			await page.goto(`/#${new URLSearchParams({ source, node: 'plate.zarr', tree: 'plate.zarr/A/01/0/labels/nuclei' })}`);
			const details = page.getByTestId('tree-details');
			await expect(details).toHaveAttribute('data-kind', 'label');
			await expect(details.getByRole('heading', { name: 'Record' })).toBeVisible();
			await expect(page.getByTestId('tree-record')).not.toContainText('Reading');
			await expect(page.getByTestId('tree-record')).not.toContainText('Fractal');
			await expect(page.getByTestId('tree-block')).toHaveCount(0);
			await page.getByTestId('tree-view').click();
			const viewer = page.getByTestId('viewer');
			await expect(viewer).toHaveAttribute('data-loaded', 'true', { timeout: 60_000 });
			await expect(viewer).toHaveAttribute('data-label', 'on');
			await expect(viewer).toHaveAttribute('data-image', 'plate.zarr/A/01/0');
		});
	});
}

test('what is not an OME-Zarr plate, well or image says so', async ({ page }) => {
	await page.goto(`/#${new URLSearchParams({ source: `${DATA}/plain-0.4`, node: 'plate.zarr/A/01/0/labels' })}`);
	await expect(page.getByTestId('error')).toContainText('not an OME-Zarr plate, well or image');
	await page.goto(`/#${new URLSearchParams({ source: `${DATA}/plain-0.4`, node: 'nothing.zarr' })}`);
	await expect(page.getByTestId('error')).toContainText('no zarr.json and no .zattrs');
});
