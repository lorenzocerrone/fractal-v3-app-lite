// A node of the tree opens in a viewer. In napari: the page asks the server, and the
// runner starts napari on the folder of the node. Here napari is a fake that writes
// its arguments down. In the page: the runner starts a read-only server of the files
// of the dataset, and the page reads the pixels from it and draws them.
import { test, expect } from '@playwright/test';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { demo, finishRun, openProject, pixels, projectPath, showDataset } from './helpers.js';

// A window with room for the tree and the view of a node below it.
test.use({ viewport: { width: 1400, height: 1000 } });

const home = process.env.FRACTAL_LITE_UI_HOME;
const NAME = 'viewer';

test('the plate opens in napari', async ({ page, request }) => {
	const api = await demo(request, NAME);
	await finishRun(api, NAME);
	const folder = (await api.get(`/datasets/${NAME}`)).folder;
	const args = join(home, 'viewer-args');
	rmSync(args, { force: true });

	await openProject(page, NAME);
	await showDataset(page);
	await page.locator('.node', { has: page.locator('.dot.plate') }).first().click();
	await page.getByRole('button', { name: 'Open in napari' }).click();
	await expect(page.getByTestId('viewer-opened')).toBeVisible();
	await expect.poll(() => existsSync(args)).toBe(true);
	expect(readFileSync(args, 'utf-8').trim()).toBe(`--plugin napari-ome-zarr ${folder}/plate.zarr`);
});

test('the page draws an image, the objects of a label and the wells of a plate', async ({ page, request, baseURL }) => {
	const name = 'viewer-page';
	const api = await demo(request, name, { rows: 'A', columns: 2, fields: 1 });
	await finishRun(api, name);
	const node = (path) => `${projectPath(name)}?node=${encodeURIComponent(`${path}|`)}`;
	const row = (path) => page.locator(`[data-testid="tree-row"][data-key="${path}|"]`);
	const canvas = page.getByTestId('viewer-canvas');
	const objects = page.getByTestId('viewer-labels');
	// Each answer of the server of the files that is not the file: there is none.
	const refused = [];
	page.on('response', (answer) => {
		if (!answer.url().startsWith(baseURL) && answer.status() >= 400) refused.push(`${answer.status()} ${answer.url()}`);
	});

	// An image: its plane is on the canvas, with the size of the array, and from the
	// darkest pixel to the brightest. One channel with no colour is grey.
	await page.goto(node('plate.zarr/A/1/0'));
	await expect(page.getByTestId('viewer')).toBeVisible();
	await expect(canvas).toHaveAttribute('data-drawn', '0/0/0');
	const image = await pixels(canvas);
	expect(image).toMatchObject({ width: 128, height: 128, least: 0, most: 255, grey: true });
	await expect(page.getByTestId('viewer-channel')).toHaveCount(1);
	await expect(page.getByTestId('viewer-error')).toHaveCount(0);

	// The range of the channel is the least and the most of the plane, which the
	// page shows. With the most as the value that is black, the plane is black.
	const black = page.getByLabel('the value that is black, for channel 0');
	const most = Number(await page.getByLabel('the value that is the full colour, for channel 0').getAttribute('placeholder'));
	expect(most).toBeGreaterThan(Number(await black.getAttribute('placeholder')));
	await black.fill(String(most));
	await black.press('Enter');
	await expect.poll(async () => (await pixels(canvas)).most).toBe(0);
	await black.fill('');
	await black.press('Enter');
	await expect.poll(async () => (await pixels(canvas)).most).toBe(255);
	// A channel that does not show: black too.
	await page.getByLabel('show channel 0').uncheck();
	await expect.poll(async () => (await pixels(canvas)).most).toBe(0);
	await page.getByLabel('show channel 0').check();
	await expect.poll(async () => (await pixels(canvas)).most).toBe(255);

	// The smaller level of the pyramid.
	await page.getByLabel('the level of the pyramid').selectOption({ label: '64 × 64' });
	await expect(canvas).toHaveAttribute('data-drawn', '1/0/0');
	expect(await pixels(canvas)).toMatchObject({ width: 64, height: 64 });

	// The objects of its label, over it: each in a colour, and nothing between them.
	await expect(objects).not.toHaveAttribute('data-drawn');
	await page.getByTestId('viewer-overlay').selectOption({ label: 'nuclei' });
	await expect(objects).toHaveAttribute('data-drawn', /^1\//);
	await expect(page.getByTestId('viewer-objects')).toHaveText(/^[1-9]\d* in this plane$/);
	const over = await pixels(objects);
	expect(over).toMatchObject({ width: 64, height: 64, grey: false });
	expect(over.filled).toBeGreaterThan(0);
	expect(over.filled).toBeLessThan(64 * 64);

	// The larger view shows the same level, with the same label.
	await page.getByRole('button', { name: '⤢ larger' }).click();
	const dialog = page.getByTestId('viewer-dialog');
	await expect(dialog.getByTestId('viewer-canvas')).toHaveAttribute('data-drawn', '1/0/0');
	await expect(dialog.getByTestId('viewer-objects')).toHaveText(/in this plane$/);
	await expect(page.getByTestId('viewer-canvas')).toHaveCount(1);
	await page.keyboard.press('Escape');
	await expect(dialog).toHaveCount(0);
	await expect(canvas).toHaveAttribute('data-drawn', '1/0/0');

	// The label itself: over the image that it is of.
	await row('plate.zarr/A/1/0/labels/nuclei').click();
	await expect(objects).toHaveAttribute('data-drawn', /^0\//);
	await expect(canvas).toHaveAttribute('data-drawn', '0/0/0');
	expect((await pixels(canvas)).most).toBe(255);
	expect((await pixels(objects)).filled).toBeGreaterThan(0);

	// The plate: one picture for each well, and a click goes to its image.
	await row('plate.zarr').click();
	const cells = page.getByTestId('viewer-cell');
	await expect(cells).toHaveCount(2);
	await expect.poll(() => cells.locator('img').evaluateAll((all) => all.filter((one) => one.naturalWidth > 0).length)).toBe(2);
	await cells.nth(1).click();
	await expect(page).toHaveURL(/node=plate\.zarr\/A\/2\/0%7C/);
	await expect(canvas).toHaveAttribute('data-drawn', '0/0/0');

	// A table has no view, and the view of a node folds.
	await row('plate.zarr/A/1/tables/well').click();
	await expect(page.getByTestId('node-detail')).toContainText('well');
	await expect(page.getByTestId('section-view')).toHaveCount(0);
	expect(refused).toEqual([]);

	// The server of the files ended, as it does after a time with no request: the
	// next view asks for it again and draws.
	const files = `/datasets/${name}/files`;
	const first = (await api.post(files)).url;
	expect((await (await request.delete(`/api${files}`, { headers: api.headers })).json()).stopped).toBe(true);
	await row('plate.zarr/A/1/0').click();
	await expect(canvas).toHaveAttribute('data-drawn', '0/0/0');
	expect((await pixels(canvas)).most).toBe(255);
	await expect(page.getByTestId('viewer-error')).toHaveCount(0);
	const second = (await api.post(files)).url;
	expect(second).not.toBe(first);

	// A page that leaves the project ends the server: nothing reads from it.
	await page.getByRole('link', { name: 'Projects', exact: true }).click();
	await expect(page.getByTestId('project-name')).toHaveCount(0);
	await expect.poll(async () => (await api.post(files)).url).not.toBe(second);
	await request.delete(`/api${files}`, { headers: api.headers });
});
