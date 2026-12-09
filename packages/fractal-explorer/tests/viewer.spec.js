// A click on a point of the scatter: its object in the image, in vizarr, on the spike
// fixture. Each image there has the label nuclei, four boxes, and a masking ROI table
// of them (tests/fixtures/make_spike_fixture.py).
import { expect, test } from '@playwright/test';
import { DATA } from '../playwright.config.js';
import { clickPoint, exploreUrl, ready as plotsReady, urlView } from './helpers.js';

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
/** The scatter answers the view: a table of one image has no plate, so no heatmap. */
async function ready(page, plate = true) {
	if (plate) return plotsReady(page);
	const root = page.getByTestId('explore');
	await expect(root).toHaveAttribute('data-ready', 'true', { timeout: 60_000 });
	await expect(page.getByTestId('scatter')).toHaveAttribute('data-stamp', await root.getAttribute('data-stamp'));
}
const near = (a, b) => Object.keys(b).every((key) => Math.abs(a[key] - b[key]) < 1e-3);

test('a click on a point opens its object: the image, the label on, the box of the masking ROI table, the camera on it', async ({
	page
}) => {
	const table = 'plate.zarr/A/02/0/tables/nuclei_features';
	await page.goto(exploreUrl(`${DATA}/spike`, table, { x: 'area', y: 'DAPI_intensity_mean' }));
	await ready(page, false);
	await expect(page.getByTestId('object-hint')).toHaveText('Click a point to see its object in the image.');

	// Label 3 has the largest area: 120 × 120 pixels.
	await clickPoint(page, 'kept', 120 * 120 * PIX * PIX);
	await expect.poll(() => urlView(page).object).toBe(2);
	const card = page.getByTestId('object');
	await expect(card).toHaveAttribute('data-state', 'found');
	await expect(page.getByTestId('object-name')).toHaveText('nuclei 3 in plate.zarr/A/02/0');
	const viewer = page.getByTestId('viewer');
	await expect(viewer).toHaveAttribute('data-loaded', 'true', { timeout: 60_000 });
	await expect(viewer).toHaveAttribute('data-from', 'masking');
	await expect(viewer).toHaveAttribute('data-label', 'on');
	await expect.poll(async () => near(JSON.parse((await viewer.getAttribute('data-box')) || '{}'), boxOf(3))).toBe(true);
	// Beside the scatter, at the same height; vizarr's panel closed, so the image has
	// the whole viewer.
	await expect(viewer).toHaveAttribute('data-panel', 'closed');
	const [plot, beside] = await Promise.all([page.locator('[data-testid="scatter-row"] > section').first().boundingBox(), page.getByTestId('object').boundingBox()]);
	expect(beside.x).toBeGreaterThan(plot.x + plot.width);
	expect(Math.abs(beside.y - plot.y)).toBeLessThan(2);
	// The camera: on the middle of the box, the view 3 times its side.
	await expect
		.poll(async () => {
			const view = JSON.parse((await viewer.getAttribute('data-view')) || 'null');
			const box = boxOf(3);
			return view && Math.hypot(view.target[0] - (box.x + box.lenX / 2), view.target[1] - (box.y + box.lenY / 2)) < 0.5;
		})
		.toBe(true);
	// The point of the object has a ring in the scatter.
	await expect
		.poll(() => page.getByTestId('scatter').evaluate((element) => element._fullData.some((one) => one.name === 'in the viewer')))
		.toBe(true);

	// Another point: the same viewer, the camera on the next box.
	await clickPoint(page, 'kept', 40 * 40 * PIX * PIX);
	await expect(page.getByTestId('object-name')).toHaveText('nuclei 4 in plate.zarr/A/02/0');
	await expect.poll(async () => near(JSON.parse((await viewer.getAttribute('data-box')) || '{}'), boxOf(4))).toBe(true);

	// The object is in the link: a reload opens it again.
	await page.reload();
	await ready(page, false);
	await expect(page.getByTestId('object-name')).toHaveText('nuclei 4 in plate.zarr/A/02/0');
	await expect(page.getByTestId('viewer')).toHaveAttribute('data-loaded', 'true', { timeout: 60_000 });

	// Close: the view has no object.
	await page.getByTestId('object-close').click();
	await expect(page.getByTestId('object-hint')).toBeVisible();
	expect(urlView(page).object).toBeUndefined();
});

test('the image tables of one name joined: the row names its image, by its place', async ({ page }) => {
	await page.goto(exploreUrl(`${DATA}/spike`, 'images:nuclei_features', { x: 'area', y: 'DAPI_intensity_mean', well: 'A02' }));
	await ready(page);
	// The points of well A02 are drawn again in orange: its label 1.
	await clickPoint(page, 'selected well', 60 * 80 * PIX * PIX);
	await expect(page.getByTestId('object-name')).toHaveText('nuclei 1 in plate.zarr/A/02/0');
	const viewer = page.getByTestId('viewer');
	await expect(viewer).toHaveAttribute('data-loaded', 'true', { timeout: 60_000 });
	await expect.poll(async () => near(JSON.parse((await viewer.getAttribute('data-box')) || '{}'), boxOf(1))).toBe(true);
});

test('a plate table of 10^6 rows draws a density: no point to click, and the page says so', async ({ page }) => {
	await page.goto(exploreUrl(`${DATA}/spike`, 'plate.zarr/tables/big_features'));
	await ready(page);
	await expect(page.getByTestId('object-hint')).toContainText('filter the rows down to points');
});
