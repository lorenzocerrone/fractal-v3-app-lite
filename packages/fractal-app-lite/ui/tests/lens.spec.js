// The dataset pane answers one question at a time with its marks: what the next
// run changes, what a step takes, what it made, what a run made. A node that the
// next run creates is in the tree before it exists, and each name in the record of
// a node is a link to its pane.
import { test, expect } from '@playwright/test';
import { demo, openProject, openStep, runButton } from './helpers.js';

const tree = (page) => page.getByTestId('tree');
const rows = (page) => page.getByTestId('tree-row');
const words = (page) => page.getByTestId('lens-words');
const detail = (page) => page.getByTestId('node-detail');
const row = (page, key) => page.locator(`[data-testid="tree-row"][data-key="${key}"]`);

test('the tree shows what the next run does, and a node leads to its step and its run', async ({ page, request }) => {
	const name = 'lens';
	await demo(request, name, { rows: 'A', columns: 2, fields: 1 });
	await openProject(page, name);

	// Before the first run: the nodes that the run creates are in the tree, each
	// with its step. An image is of a job that starts now; a label waits for it.
	await expect(page.getByTestId('lens')).toHaveValue('next');
	await expect(words(page)).toHaveAttribute('data-count', '10');
	await expect(tree(page).locator('.node.ghost')).toHaveCount(10);
	const image = row(page, 'plate.zarr/A/1/0|');
	await expect(image).toHaveAttribute('data-mark', 'new');
	await expect(image).toContainText('convert');
	await expect(row(page, 'plate.zarr/A/1/0/labels/nuclei|')).toHaveAttribute('data-mark', 'queued');

	// A node that does not exist yet has a record: what creates it, as a link.
	await image.click();
	await expect(page.getByTestId('node-coming')).toBeVisible();
	await detail(page).getByTestId('node-step').click();
	await expect(page).toHaveURL(/step=convert/);
	await expect(page.getByTestId('step-editor').getByRole('heading', { name: 'Convert' })).toBeVisible();

	// The run creates them: the same rows are nodes now, and the selection stays.
	await runButton(page).click();
	await expect(page.getByTestId('run-state')).toHaveText('complete');
	await expect(words(page)).toHaveAttribute('data-count', '0');
	await expect(tree(page).locator('.node.ghost')).toHaveCount(0);
	await expect(image).not.toHaveAttribute('data-mark');
	await expect(detail(page).getByTestId('node-coming')).toHaveCount(0);
	await expect(detail(page).getByTestId('node-takers')).toBeVisible();

	// The record of a node of a job: its step, its run with the log of its job, and
	// the node that it was made from.
	await row(page, 'plate.zarr/A/1/0/labels/nuclei|').click();
	await expect(detail(page).getByTestId('node-step')).toHaveText('segment');
	await expect(detail(page).getByTestId('node-from')).toBeVisible();
	await detail(page).getByRole('button', { name: 'plate.zarr/A/1/0', exact: true }).click();
	await expect(page).toHaveURL(/node=plate\.zarr\/A\/1\/0%7C/);
	await page.goBack();
	await expect(detail(page).getByTestId('node-step')).toHaveText('segment');
	await detail(page).getByTestId('node-run').click();
	await expect(page).toHaveURL(/run=[0-9a-f-]+&job=[0-9a-f-]+/);
	await expect(page.getByTestId('drawer')).toHaveAttribute('data-open', 'true');
	await expect(page.getByTestId('drawer')).toHaveAttribute('data-tab', 'log');
	await expect(page.getByTestId('log')).toBeVisible();

	// What the step made: its nodes, each with its output. The owner of a node comes
	// from the workflow on the server, so this is before the edit below: once the
	// server holds the new threshold, no job of the workflow made these nodes.
	const editor = await openStep(page, 'Segment nuclei');
	await page.getByTestId('lens').selectOption('out');
	await expect(words(page)).toHaveAttribute('data-count', '4');
	await expect(row(page, 'plate.zarr/A/1/0/labels/nuclei|')).toHaveAttribute('data-mark', 'label');
	await expect(row(page, 'plate.zarr/A/1/0/tables/nuclei_ROI_table|')).toHaveAttribute('data-mark', 'roi_table');
	await page.getByTestId('lens').selectOption('next');

	// A new threshold: the labels and what comes from them are created again.
	await editor.locator('#p-threshold').fill('0.3');
	await editor.locator('#p-threshold').blur();
	await expect(words(page)).toHaveAttribute('data-count', '8');
	await expect(tree(page).locator('[data-mark="rerun"]')).toHaveCount(8);
	await expect(detail(page).getByTestId('node-mark')).toHaveAttribute('data-state', 'rerun');

	// A count of the editor shows its nodes in the tree: the inputs of the step.
	await expect(editor.getByTestId('primary-count')).toHaveAttribute('data-count', '2');
	await editor.getByTestId('primary-count').click();
	await expect(page.getByTestId('lens')).toHaveValue('in');
	await expect(words(page)).toHaveAttribute('data-count', '2');
	await expect(tree(page).locator('.node.marked')).toHaveCount(2);
	await expect(row(page, 'plate.zarr/A/2/0|')).toHaveClass(/marked/);

	// Only the marked nodes, with the nodes above them: the collection, the plate,
	// two wells and two images.
	await page.getByTestId('lens-only').check();
	await expect(rows(page)).toHaveCount(6);
	await page.getByTestId('lens-only').uncheck();

	// What the run made.
	await page.getByTestId('lens').selectOption('run');
	await expect(words(page)).toHaveAttribute('data-count', '10');
	await page.getByTestId('lens').selectOption('all');
	await expect(tree(page).locator('.node.marked')).toHaveCount(0);

	// The arrow keys move in the tree, and close and open a node.
	await row(page, 'plate.zarr/A/1|').click();
	await page.keyboard.press('ArrowDown');
	await expect(row(page, 'plate.zarr/A/1/0|')).toHaveAttribute('aria-selected', 'true');
	await page.keyboard.press('ArrowLeft');
	await expect(row(page, 'plate.zarr/A/1/0/labels/nuclei|')).toHaveCount(0);
	await page.keyboard.press('ArrowLeft');
	await expect(row(page, 'plate.zarr/A/1|')).toHaveAttribute('aria-selected', 'true');
	await expect(page).toHaveURL(/node=plate\.zarr\/A\/1%7C/);
});

test('a long tree draws the rows of its window, and a node of the address is in view', async ({ page, request }) => {
	const name = 'lens-long';
	const api = await demo(request, name, { rows: 'ABCDEFGH', columns: 12, fields: 2 });
	const nodes = await api.get(`/datasets/${name}/nodes`);
	expect(nodes.length).toBeGreaterThan(280);
	const last = nodes.filter((one) => one.type === 'auxiliary').at(-1);

	// A large dataset opens with its wells closed. The node of the address is far
	// down, inside a closed well: the well opens and the tree scrolls to it.
	// The nodes of the next run come after the nodes that exist, here a second
	// late: they add rows above the node, and the node stays in view (A24).
	await page.route('**/preview', async (route) => {
		await new Promise((done) => setTimeout(done, 1000));
		await route.continue();
	});
	await page.goto(`/projects/${name}?node=${encodeURIComponent(`${last.path}|${last.id}`)}`);
	const chosen = page.locator('[data-testid="tree-row"][aria-selected="true"]');
	await expect(chosen).toBeInViewport();
	await expect(chosen).toContainText(last.id);
	await expect(page.getByTestId('node-detail')).toContainText(last.path);
	await expect(words(page)).toHaveAttribute('data-count', '864');
	await expect(rows(page).and(page.locator('[data-mark="new"]')).first()).toBeVisible();
	await expect(chosen).toBeInViewport();
	await page.unroute('**/preview');
	// The user scrolls away: the tree is theirs, and a change of its rows does not
	// bring the node back.
	await tree(page).hover();
	await page.mouse.wheel(0, -600);
	await expect(chosen).not.toBeInViewport();
	await page.getByTestId('lens').selectOption('all');
	await expect(page.locator('[data-testid="tree-row"][data-mark="new"]')).toHaveCount(0);
	await expect(chosen).not.toBeInViewport();
	await page.getByTestId('lens').selectOption('next');

	// With every well open, the tree has many more rows than the page draws.
	await page.getByTestId('lens-only').check();
	// An image, a label and a table for each of the 192 units, and a table for each well.
	await expect(page.getByTestId('lens-words')).toHaveAttribute('data-count', '864');
	const drawn = await page.getByTestId('tree-row').count();
	expect(drawn).toBeGreaterThan(10);
	expect(drawn).toBeLessThan(120);
	await page.getByTestId('tree').evaluate((box) => (box.scrollTop = box.scrollHeight));
	await expect(page.getByTestId('tree-row').last()).toBeInViewport();
	expect(await page.getByTestId('tree-row').count()).toBeLessThan(120);
});
