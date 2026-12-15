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
	const card = page.getByTestId('object-body');
	await expect(card).toHaveAttribute('data-state', 'found');
	await expect(page.getByTestId('object-name')).toHaveText('nuclei 3 in plate.zarr/A/02/0');
	const viewer = page.getByTestId('viewer');
	await expect(viewer).toHaveAttribute('data-loaded', 'true', { timeout: 60_000 });
	await expect(viewer).toHaveAttribute('data-from', 'masking');
	await expect(viewer).toHaveAttribute('data-label', 'on');
	await expect.poll(async () => near(JSON.parse((await viewer.getAttribute('data-box')) || '{}'), boxOf(3))).toBe(true);
	// vizarr's panel closed, so the image has the whole viewer.
	await expect(viewer).toHaveAttribute('data-panel', 'closed');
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

	// The panel floats: in sight when the page scrolls down, moved by its
	// title bar, folded to it and unfolded; where it is stays after a reload.
	const panel = page.getByTestId('object');
	await page.getByTestId('export').scrollIntoViewIfNeeded();
	await page.mouse.wheel(0, 2000);
	const inWindow = (box) => box.y >= 0 && box.y + box.height <= 1000 && box.x >= 0 && box.x + box.width <= 1400;
	expect(inWindow(await panel.boundingBox())).toBe(true);
	const before = await panel.boundingBox();
	const handle = await page.getByTestId('floating-handle').boundingBox();
	await page.mouse.move(handle.x + 60, handle.y + handle.height / 2);
	await page.mouse.down();
	await page.mouse.move(handle.x - 340, handle.y + handle.height / 2 - 200, { steps: 8 });
	await page.mouse.up();
	const after = await panel.boundingBox();
	expect(Math.abs(after.x - (before.x - 400))).toBeLessThan(2);
	expect(Math.abs(after.y - (before.y - 200))).toBeLessThan(2);
	await page.getByTestId('floating-fold').click();
	await expect(panel).toHaveAttribute('data-folded', 'true');
	await expect(viewer).toBeHidden();
	expect((await panel.boundingBox()).height).toBeLessThan(60);
	await page.getByTestId('floating-fold').click();
	await expect(viewer).toBeVisible();

	// The object is in the link: a reload opens it again.
	await page.reload();
	await ready(page, false);
	await expect(page.getByTestId('object-name')).toHaveText('nuclei 4 in plate.zarr/A/02/0');
	await expect(page.getByTestId('viewer')).toHaveAttribute('data-loaded', 'true', { timeout: 60_000 });
	const kept = await page.getByTestId('object').boundingBox();
	expect(Math.abs(kept.x - after.x)).toBeLessThan(2);
	expect(Math.abs(kept.y - after.y)).toBeLessThan(2);

	// Close: the view has no object.
	await page.getByTestId('object-close').click();
	await expect(page.getByTestId('object')).toHaveCount(0);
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

test('an image opened below its plate: the row of its table names its image by its path, with no well to place it', async ({ page }) => {
	// The node is the image: the catalogue has no well, and the list of its tables opens
	// the table as the image tables of its name, of which there is one.
	const image = 'plate.zarr/A/02/0';
	await page.goto(`/#${new URLSearchParams({ source: `${DATA}/spike`, node: image })}`);
	await page.locator('[data-testid="table-group"][data-name="nuclei_features"]').getByRole('link', { name: 'Explore' }).click();
	await ready(page, false);
	expect(new URLSearchParams(new URL(page.url()).hash.slice(1)).get('table')).toBe('images:nuclei_features');
	// Label 3 has the largest area: 120 × 120 pixels.
	await clickPoint(page, 'kept', 120 * 120 * PIX * PIX);
	await expect(page.getByTestId('object-body')).toHaveAttribute('data-state', 'found');
	await expect(page.getByTestId('object-name')).toHaveText(`nuclei 3 in ${image}`);
	const viewer = page.getByTestId('viewer');
	await expect(viewer).toHaveAttribute('data-loaded', 'true', { timeout: 60_000 });
	await expect(viewer).toHaveAttribute('data-image', image);
	await expect.poll(async () => near(JSON.parse((await viewer.getAttribute('data-box')) || '{}'), boxOf(3))).toBe(true);
});

test('a plate table of 10^6 rows draws a density: no point to click, and the page says so', async ({ page }) => {
	await page.goto(exploreUrl(`${DATA}/spike`, 'plate.zarr/tables/big_features'));
	await ready(page);
	await expect(page.getByTestId('object-hint')).toContainText('filter the rows down to points');
});
