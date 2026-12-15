// A node of the tree opens in a viewer. In napari: the page asks the server, and the
// runner starts napari on the folder of the node. Here napari is a fake that writes
// its arguments down. In vizarr: a small window of the browser, which reads the
// pixels from a read-only server of the files of the dataset that the runner starts.
// vizarr is the React component of `@biongff/vizarr`, which draws with WebGL: a
// test looks at a picture of the window.
import { test, expect } from '@playwright/test';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
	await expect(view.getByTestId('view-label')).toHaveText('Label nuclei');
	await expect(view.getByTestId('view-label')).toHaveAttribute('data-state', 'on');
	await expect(nuclei).toBeChecked();
	await expect.poll(async () => (await drawn(view)).coloured).toBeGreaterThan(100);
	expect(context.pages()).toHaveLength(2);

	// A label that the image does not have: the window says so, and shows the image.
	await view.goto(windowOn(name, 'plate.zarr/A/1/0', '&labels=nothing'));
	await expect(view.getByTestId('view-label')).toHaveText('Label nothing: not found by the viewer', { timeout: 15_000 });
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
	await view.getByRole('button', { name: 'Load again' }).click();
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

test('the regions of a ROI table over the image, and the clicks both ways', async ({ page, request, context }) => {
	// `segment` writes a masking ROI table of its label; the table of an image opens
	// the image with the regions of the table (`ui/src/lib/viewer/vizarr/regions.jsx`).
	const name = 'viewer-regions';
	const api = await demo(request, name);
	await finishRun(api, name);
	const image = 'plate.zarr/A/1/0';
	const rois = `${image}/tables/nuclei_ROI_table`;

	// The button of the ROI table opens its image, with the table, in the window.
	await page.goto(`${projectPath(name)}?node=${encodeURIComponent(`${rois}|`)}`);
	const [view] = await Promise.all([context.waitForEvent('page'), page.getByTestId('open-vizarr').click()]);
	await expect(view).toHaveURL(/node=plate\.zarr%2FA%2F1%2F0&table=nuclei_ROI_table$/);
	await expect(view.getByTestId('view-table')).toHaveText('Table nuclei_ROI_table');
	await expect(view.getByTestId('regions').getByRole('button').first()).toBeVisible();
	await view.close();

	// A camera of the address: the image of 128 pixels of 0.65 um, about 400 pixels
	// wide in the middle of the viewer, away from the menu of vizarr and the list.
	const camera = { target: [41.6, 41.6], zoom: 2.25 };
	await page.goto(windowOn(name, image, `&table=nuclei_ROI_table&view=41.6,41.6,2.25`));
	const panel = page.getByTestId('regions');
	const read = async (what) => JSON.parse(await panel.getAttribute(`data-${what}`));
	await expect.poll(() => read('view')).toEqual(camera);
	// The regions that the window read, in micrometres: one for each object, in
	// the image, and named in the list.
	const boxes = await read('regions');
	expect(boxes.length).toBeGreaterThan(2);
	expect(await panel.getByRole('button').allTextContents()).toEqual(boxes.map((one) => one.name));
	for (const { x, y, lenX, lenY } of boxes) {
		expect(x >= 0 && y >= 0 && lenX > 0 && lenY > 0 && x + lenX <= 83.2 && y + lenY <= 83.2).toBe(true);
	}

	// Each outline by the pixels: red on the middle of each side of the box of a
	// region, where the camera puts it.
	const size = await page.getByTestId('vizarr').boundingBox();
	const at = (point) => onScreen(point, camera, size);
	// An outline of 2 pixels at a place between pixels mixes with the grey image
	// under it: red is red well above green and blue, yellow the same with blue.
	const red = ([r, g, b]) => r > 180 && r - Math.max(g, b) > 100;
	const yellow = ([r, g, b]) => Math.min(r, g) > 180 && Math.min(r, g) - b > 100;
	const sides = ({ x, y, lenX, lenY }) =>
		[
			[x + lenX / 2, y],
			[x + lenX / 2, y + lenY],
			[x, y + lenY / 2],
			[x + lenX, y + lenY / 2]
		].map(at);
	await expect.poll(async () => (await colours(page, boxes.flatMap(sides))).every(red)).toBe(true);
	// The image is under them.
	expect((await drawn(page)).bright).toBeGreaterThan(500);

	// A click on a region in the image chooses it in the list; the camera stays.
	const one = boxes[1];
	const [cx, cy] = at([one.x + one.lenX / 2, one.y + one.lenY / 2]);
	await page.mouse.click(size.x + cx, size.y + cy);
	await expect(panel.getByRole('button', { name: one.name, exact: true })).toHaveAttribute('aria-pressed', 'true');
	await expect(page).toHaveURL(new RegExp(`roi=${one.name}(&|$)`));
	expect(await read('view')).toEqual(camera);
	await expect.poll(async () => (await colours(page, sides(one))).every(yellow)).toBe(true);
	// A click on no region takes the choice away.
	const [ex, ey] = at([1, 82]);
	await page.mouse.click(size.x + ex, size.y + ey);
	await expect(panel).toHaveAttribute('data-chosen', '');
	await expect(page).not.toHaveURL(/roi=/);

	// A click on a region in the list moves the camera to it.
	const other = boxes[0];
	await panel.getByRole('button', { name: other.name, exact: true }).click();
	await expect
		.poll(async () => (await read('view')).target)
		.toEqual([other.x + other.lenX / 2, other.y + other.lenY / 2]);
	const moved = await read('view');

	// The choice and the camera are in the address: a reload keeps them.
	await expect(page).toHaveURL(/view=/);
	await expect.poll(() => new URL(page.url()).searchParams.get('roi')).toBe(other.name);
	await page.waitForTimeout(500); // the camera at rest goes to the address
	await page.reload();
	await expect(panel.getByRole('button', { name: other.name, exact: true })).toHaveAttribute('aria-pressed', 'true');
	await expect.poll(async () => (await read('view'))?.target.map((v) => Math.round(v * 10))).toEqual(moved.target.map((v) => Math.round(v * 10)));

	// The same kind of table in the two other formats, as ngio writes them
	// (`src/lib/testdata/formats`; a converter writes its fields of view in CSV): the
	// window reads the same regions from the file of the table.
	const formats = join(import.meta.dirname, '../src/lib/testdata/formats');
	const truth = JSON.parse(readFileSync(join(formats, 'truth.json'), 'utf8'));
	const folder = (await api.get(`/datasets/${name}`)).folder;
	for (const table of ['fov_csv', 'fov_parquet', 'masking_csv', 'masking_parquet']) {
		cpSync(join(formats, 'tables', table), join(folder, image, 'tables', table), { recursive: true });
		await page.goto(windowOn(name, image, `&table=${table}`));
		const wanted = truth[table.split('_')[0]].regions;
		await expect.poll(() => read('regions')).toEqual(wanted);
		expect(await panel.getByRole('button').allTextContents()).toEqual(wanted.map((one) => one.name));
	}
	// A ROI table in JSON: the window says which formats it reads.
	const json = join(folder, image, 'tables', 'fov_json');
	mkdirSync(json);
	const attributes = { backend: 'json', type: 'roi_table', table_version: '1', index_key: 'FieldIndex' };
	writeFileSync(join(json, 'zarr.json'), JSON.stringify({ zarr_format: 3, node_type: 'group', attributes }));
	await page.goto(windowOn(name, image, '&table=fov_json'));
	await expect(page.getByTestId('regions-error')).toHaveText('fov_json is in JSON: the viewer reads ROI tables in AnnData, in Parquet and in CSV');

	// A table that is no ROI table: the window says so, and shows the image.
	await page.goto(windowOn(name, image, '&table=nuclei'));
	await expect(page.getByTestId('regions-error')).toHaveText('nuclei is a table with no type, not a ROI table');
	await expect.poll(async () => (await drawn(page)).bright).toBeGreaterThan(500);
	await request.delete(`/api/datasets/${name}/files`, { headers: api.headers });
});

