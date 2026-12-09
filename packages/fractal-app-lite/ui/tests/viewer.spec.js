// A node of the tree opens in the viewer: the page asks the server, and the runner
// starts napari on the folder of the node. Here napari is a fake that writes its
// arguments down.
import { test, expect } from '@playwright/test';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { demo, finishRun, openProject, showDataset } from './helpers.js';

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
