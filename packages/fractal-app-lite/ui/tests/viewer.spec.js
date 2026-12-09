// A node of the tree opens in a viewer. In napari: the page asks the server, and the
// runner starts napari on the folder of the node. Here napari is a fake that writes
// its arguments down. In vizarr: a small window of the browser, which reads the
// pixels from a read-only server of the files of the dataset that the runner starts.
// vizarr is the React component of `@biongff/vizarr`, which draws with WebGL: a
// test looks at a picture of the window.
import { test, expect } from '@playwright/test';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { onScreen } from '../src/lib/viewer/window.js';
import { colours, demo, drawn, finishRun, openProject, projectPath, showDataset } from './helpers.js';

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

/** The address of the window of the viewer on a node. */
const windowOn = (name, path, more = '') => `/view/${name}?node=${encodeURIComponent(path)}${more}`;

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
	const vizarr = view.getByTestId('vizarr');
	const nuclei = vizarr.getByRole('checkbox', { name: 'Toggle label nuclei' });
	await expect(vizarr.getByText('channels', { exact: false }).first()).toBeVisible();
	await expect(nuclei).not.toBeChecked();
	// The pixels: one channel with no colour is grey, and not black.
	await expect.poll(async () => (await drawn(view)).bright).toBeGreaterThan(500);
	expect((await drawn(view)).coloured).toBe(0);

	// A label opens the image that it is of, in the same window, with its objects
	// over the image, each in a colour: the window turned the label on.
	await row('plate.zarr/A/1/0/labels/nuclei').click();
	await open.click();
	await expect(view).toHaveURL(/node=plate\.zarr%2FA%2F1%2F0&labels=nuclei$/);
	await expect(view.getByTestId('view-label')).toHaveText('label nuclei');
	await expect(view.getByTestId('view-label')).toHaveAttribute('data-state', 'on');
	await expect(nuclei).toBeChecked();
	await expect.poll(async () => (await drawn(view)).coloured).toBeGreaterThan(100);
	expect(context.pages()).toHaveLength(2);

	// A label that the image does not have: the window says so, and shows the image.
	await view.goto(windowOn(name, 'plate.zarr/A/1/0', '&labels=nothing'));
	await expect(view.getByTestId('view-label')).toHaveText('label nothing: not found by the viewer', { timeout: 15_000 });
	await expect.poll(async () => (await drawn(view)).bright).toBeGreaterThan(500);

	// The plate: its wells in one picture. A click on a well goes into it, in the
	// same window, and the line of the window says where.
	await row('plate.zarr').click();
	await open.click();
	await expect(view).toHaveURL(/node=plate\.zarr$/);
	await expect(view.getByTestId('view-node')).toHaveText('plate.zarr');
	await expect.poll(async () => (await drawn(view)).bright).toBeGreaterThan(500);
	const [x, y] = (await drawn(view)).spot;
	const box = await vizarr.boundingBox();
	await view.mouse.click(box.x + x + 3, box.y + y + 3);
	await expect(view.getByTestId('view-node')).toHaveText(/^plate\.zarr\/A\/[12]$/);
	await expect(vizarr.getByText(/^Well A[12]$/).first()).toBeVisible();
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
	await expect(view.getByTestId('view-node')).toHaveText('plate.zarr');
	await expect.poll(async () => (await drawn(view)).bright).toBeGreaterThan(500);
	expect((await api.post(files)).url).not.toBe(first);

	// A node that the dataset does not have: the window says so.
	await view.goto(windowOn(name, 'plate.zarr/Z/9'));
	await expect(view.getByTestId('view-error')).toContainText('has no node plate.zarr/Z/9');
	await request.delete(`/api${files}`, { headers: api.headers });
});

test('the window adds to vizarr: a rectangle over the image, the camera, the pointer', async ({ page, request }) => {
	// What the viewer of regions will need. A plugin of the window, off unless the
	// address asks for it, gives vizarr a `PolygonLayer` of deck.gl, sets the camera
	// and writes down what vizarr tells it (`ui/src/lib/viewer/vizarr/probe.js`).
	const name = 'viewer-probe';
	const api = await demo(request, name);
	await finishRun(api, name);
	const rectangle = [10, 20, 40, 30]; // x, y, width, height
	const camera = { target: [30, 30], zoom: 2 };
	await page.goto(windowOn(name, 'plate.zarr/A/1/0', `&probe=${rectangle}&view=30,30,2`));
	const probe = page.getByTestId('probe');
	const told = async (what) => JSON.parse(await probe.getAttribute(`data-${what}`));

	// The camera: the window set it, and vizarr reports it back.
	await expect.poll(() => told('view')).toEqual(camera);
	// The coordinates of the view are the ones of the image, in micrometres: the
	// image is 128 pixels of 0.65 micrometres.
	const bounds = await told('bounds');
	expect(bounds.spatialUnit).toBe('micrometer');
	expect([bounds.xMin, bounds.yMin]).toEqual([0, 0]);
	expect(bounds.xMax).toBeCloseTo(128 * 0.65, 3);

	// The rectangle, by the pixels: a red edge where the camera puts it, and no red
	// inside it or outside it.
	const size = await page.getByTestId('vizarr').boundingBox();
	const at = (point) => onScreen(point, camera, size);
	const [x, y, wide, high] = rectangle;
	const edges = [
		[x + wide / 2, y],
		[x + wide / 2, y + high],
		[x, y + high / 2],
		[x + wide, y + high / 2]
	].map(at);
	const others = [
		[x + wide / 2, y + high / 2],
		[x + 5, y + 5],
		[x - 5, y + high / 2],
		[x + wide + 5, y + high + 5]
	].map(at);
	const red = ([r, g, b]) => r > 200 && g < 60 && b < 60;
	await expect.poll(async () => (await colours(page, edges)).map(red)).toEqual([true, true, true, true]);
	expect((await colours(page, others)).map(red)).toEqual([false, false, false, false]);
	// The image is under it: the picture is not black.
	expect((await drawn(page)).bright).toBeGreaterThan(500);

	// The pointer and a click, in the coordinates of the view.
	const [px, py] = at([60, 35]);
	await page.mouse.move(size.x + px, size.y + py);
	await expect.poll(async () => (await told('hover'))?.map(Math.round)).toEqual([60, 35]);
	expect(await told('click')).toBe(null);
	await page.mouse.click(size.x + px, size.y + py);
	await expect.poll(async () => (await told('click'))?.map(Math.round)).toEqual([60, 35]);

	// The user moves the camera, and the window hears of it.
	await page.mouse.wheel(0, -400);
	await expect.poll(async () => (await told('view')).zoom).toBeGreaterThan(2);
});

test('a sharded image draws', async ({ page, request }) => {
	// The chunks of a level are in one file, and the viewer reads the index at its end
	// and then each chunk with a range of bytes, from the server of the files.
	const name = 'viewer-shards';
	const api = await demo(request, name);
	const workflow = await api.get(`/datasets/${name}/workflow`);
	workflow.steps.find((step) => step.id === 'convert').parameters = { shards: true };
	await api.put(`/datasets/${name}/workflow`, workflow);
	await finishRun(api, name);
	const { node } = await api.post(`/datasets/${name}/files`, { path: 'plate.zarr/A/1/0' });
	const array = await (await request.get(`${node}/0/zarr.json`)).json();
	expect(array.codecs.map((codec) => codec.name)).toEqual(['sharding_indexed']);

	// The requests of the window for the files of the image. The server of the files
	// has a new address for the window: it started again for the origin of the page.
	const partial = [];
	const failed = [];
	const file = (address) => address.split('/plate.zarr/A/1/0/')[1] ?? null;
	page.on('response', (answer) => {
		if (file(answer.url()) === null) return;
		if (answer.status() === 206) {
			const asked = /bytes=(\d+)-(\d+)/.exec(answer.request().headers()['range'] ?? '');
			const got = /bytes (\d+)-(\d+)\/(\d+)/.exec(answer.headers()['content-range'] ?? '');
			partial.push({ path: file(answer.url()), asked: asked?.slice(1).map(Number), got: got?.slice(1).map(Number) });
		} else if (answer.status() >= 400 && answer.status() !== 404) failed.push(`${answer.status()} ${answer.url()}`);
	});
	page.on('requestfailed', (asked) => file(asked.url()) !== null && failed.push(`${asked.failure()?.errorText} ${asked.url()}`));
	await page.goto(windowOn(name, 'plate.zarr/A/1/0'));
	await expect.poll(async () => (await drawn(page)).bright).toBeGreaterThan(500);
	// The one file of a level was read in parts, and no read failed.
	const shard = partial.filter((one) => /^[01]\/c\/0\/0$/.test(one.path));
	expect(shard.length).toBeGreaterThan(1);
	expect(failed).toEqual([]);
	// vizarr asks for the index of a shard with a range that goes past the end of
	// the file. The server of the files answers up to the end, which is what makes
	// a sharded image work.
	const past = shard.filter((one) => one.asked && one.got && one.asked[1] >= one.got[2]);
	expect(past.length).toBeGreaterThan(0);
	for (const one of past) expect(one.got[1]).toBe(one.got[2] - 1);
	await request.delete(`/api/datasets/${name}/files`, { headers: api.headers });
});

test('React and vizarr load in the window of the viewer, and in no other page', async ({ page, request }) => {
	const name = 'viewer-alone';
	const api = await demo(request, name);
	await finishRun(api, name);
	// Each script that a page loads, and whether it holds a part of the viewer.
	const scripts = [];
	page.on('response', async (answer) => {
		if (!/\.js(\?|$)/.test(answer.url()) || !answer.ok()) return;
		const text = await answer.text().catch(() => '');
		scripts.push({ url: answer.url(), viewer: /deck\.gl|luma\.gl|react-dom|@mui/.test(text) });
	});
	await openProject(page, name);
	await page.goto(`${projectPath(name)}?node=${encodeURIComponent('plate.zarr/A/1/0|')}`);
	await expect(page.getByTestId('open-vizarr')).toBeVisible();
	await page.goto('/tasks');
	await page.waitForLoadState('networkidle');
	expect(scripts.length).toBeGreaterThan(3);
	expect(scripts.filter((one) => one.viewer).map((one) => one.url)).toEqual([]);
	// The window loads them.
	await page.goto(windowOn(name, 'plate.zarr/A/1/0'));
	await expect.poll(async () => (await drawn(page)).bright).toBeGreaterThan(500);
	expect(scripts.some((one) => one.viewer)).toBe(true);
	await request.delete(`/api/datasets/${name}/files`, { headers: api.headers });
});
