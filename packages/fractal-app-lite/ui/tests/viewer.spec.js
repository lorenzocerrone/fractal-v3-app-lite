// A node of the tree opens in a viewer. In napari: the page asks the server, and the
// runner starts napari on the folder of the node. Here napari is a fake that writes
// its arguments down. In vizarr: a small window of the browser, which reads the
// pixels from a read-only server of the files of the dataset that the runner starts.
import { test, expect } from '@playwright/test';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { demo, drawn, finishRun, openProject, projectPath, showDataset } from './helpers.js';

// A window with room for the tree and the record of a node below it.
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

test('a node opens in vizarr, in a small window of its own', async ({ page, request, context }) => {
	const name = 'viewer-page';
	const api = await demo(request, name, { rows: 'A', columns: 2, fields: 1 });
	await finishRun(api, name);
	const row = (path) => page.locator(`[data-testid="tree-row"][data-key="${path}|"]`);
	const open = page.getByTestId('open-vizarr');

	// The button of an image opens a window with a name, on the node.
	await page.goto(`${projectPath(name)}?node=${encodeURIComponent('plate.zarr/A/1/0|')}`);
	const [view] = await Promise.all([context.waitForEvent('page'), open.click()]);
	await expect(view).toHaveURL(/\/view\/viewer-page\?node=plate\.zarr%2FA%2F1%2F0$/);
	expect(await view.evaluate(() => [window.name, Boolean(window.opener)])).toEqual(['fractal-viewer', true]);
	await expect(view.getByTestId('view-node')).toHaveText('plate.zarr/A/1/0');
	await expect(view.getByTestId('project-name')).toHaveCount(0); // no bar of the application
	// vizarr read the image, and found its label, which is off.
	const vizarr = view.frameLocator('[data-testid="vizarr"]');
	await expect(vizarr.getByText('channels:')).toBeVisible();
	await expect(vizarr.getByText('nuclei', { exact: true })).toBeVisible();
	// The pixels: one channel with no colour is grey, and not black.
	await expect.poll(async () => (await drawn(view)).bright).toBeGreaterThan(500);
	expect((await drawn(view)).coloured).toBe(0);

	// A label opens the image that it is of, in the same window, with its objects
	// over the image, each in a colour.
	await row('plate.zarr/A/1/0/labels/nuclei').click();
	await open.click();
	await expect(view).toHaveURL(/node=plate\.zarr%2FA%2F1%2F0&labels=nuclei$/);
	await expect(view.getByTestId('view-label')).toHaveText('label nuclei');
	await expect.poll(async () => (await drawn(view)).coloured).toBeGreaterThan(100);
	expect(context.pages()).toHaveLength(2);

	// The plate: its wells in one picture.
	await row('plate.zarr').click();
	await open.click();
	await expect(view).toHaveURL(/node=plate\.zarr$/);
	await expect(vizarr.getByText('channels:')).toBeVisible();
	await expect.poll(async () => (await drawn(view)).bright).toBeGreaterThan(500);

	// A table has no viewer.
	await row('plate.zarr/A/1/tables/well').click();
	await expect(page.getByTestId('node-detail').getByRole('heading', { name: 'well' })).toBeVisible();
	await expect(open).toHaveCount(0);

	// The server of the files ended, as it does after a time with no request:
	// "load again" asks for a new one, and the viewer draws.
	const files = `/datasets/${name}/files`;
	const first = (await api.post(files)).url;
	expect((await (await request.delete(`/api${files}`, { headers: api.headers })).json()).stopped).toBe(true);
	await view.getByRole('button', { name: 'load again' }).click();
	await expect(vizarr.getByText('channels:')).toBeVisible();
	await expect.poll(async () => (await drawn(view)).bright).toBeGreaterThan(500);
	expect((await api.post(files)).url).not.toBe(first);

	// A node that the dataset does not have: the window says so.
	await view.goto(`/view/${name}?node=${encodeURIComponent('plate.zarr/Z/9')}`);
	await expect(view.getByTestId('view-error')).toContainText('has no node plate.zarr/Z/9');
	await request.delete(`/api${files}`, { headers: api.headers });
});
