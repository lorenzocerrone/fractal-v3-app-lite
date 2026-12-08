// A node of the tree opens in the viewer: the page asks the server, and the runner
// starts napari on the folder of the node. Here napari is a fake that writes its
// arguments down.
import { test, expect } from '@playwright/test';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const home = process.env.FRACTAL_LITE_UI_HOME;
const NAME = 'viewer';

test('the plate opens in napari', async ({ page, request }) => {
	const { token } = await (await request.get('/api/session')).json();
	const headers = { 'x-fractal-token': token };
	await request.post('/api/demo', { headers, data: { name: NAME, rows: 'A', columns: 1, fields: 1 } });
	await request.post(`/api/datasets/${NAME}/scan`, { headers, data: { scans: ['convert_init'] } });
	const { run } = await (await request.post(`/api/datasets/${NAME}/runs`, { headers })).json();
	await expect.poll(async () => (await (await request.get(`/api/runs/${run}`)).json()).state).toBe('complete');
	const folder = (await (await request.get(`/api/datasets/${NAME}`)).json()).folder;
	const args = join(home, 'viewer-args');
	rmSync(args, { force: true });

	await page.goto('/');
	await page.getByLabel('dataset').selectOption(NAME);
	await page.locator('nav').getByRole('button', { name: 'Dataset', exact: true }).click();
	await page.locator('.node', { has: page.locator('.dot.plate') }).first().click();
	await page.getByRole('button', { name: 'Open in napari' }).click();
	await expect(page.getByTestId('viewer-opened')).toBeVisible();
	await expect.poll(() => existsSync(args)).toBe(true);
	expect(readFileSync(args, 'utf-8').trim()).toBe(`--plugin napari-ome-zarr ${folder}/plate.zarr`);
});
