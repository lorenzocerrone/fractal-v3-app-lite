// A node in the centre (step 7 of the plan of the centre pane): a click on a node of
// the tree, or the keys of the tree, put its record in the centre, with its preview.
// The page reads the preview itself, through the data service: the coarsest level of
// an image, or the first rows of a table in Parquet.
import { test, expect } from '@playwright/test';
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chooseLens, demo, expectLens, finishRun, openProject, outlineRow } from './helpers.js';

const centre = (page) => page.getByTestId('centre');
const detail = (page) => page.getByTestId('node-detail');
const preview = (page) => page.getByTestId('preview');
const row = (page, key) => page.locator(`[data-testid="tree-row"][data-key="${key}"]`);

const IMAGE = 'plate.zarr/A/1/0';
const LABEL = `${IMAGE}/labels/nuclei`;
const TABLE = `${IMAGE}/tables/nuclei`;
const ROIS = `${IMAGE}/tables/nuclei_ROI_table`;

/** A demo project after one run, and the folder of its dataset. */
async function ranDemo(request, name) {
	const api = await demo(request, name);
	await finishRun(api, name);
	return { api, folder: (await api.get(`/datasets/${name}`)).folder };
}

test('a node of the tree goes to the centre, by a click or by the keys, with its picture', async ({ page, request }) => {
	const name = 'node-view';
	const api = await demo(request, name);
	await openProject(page, name);

	// Before the first run: a node that does not exist yet has its record, and no
	// preview, since it has no data.
	await row(page, `${IMAGE}|`).click();
	await expect(centre(page)).toHaveAttribute('data-show', 'node');
	await expect(detail(page)).toHaveAttribute('data-key', `${IMAGE}|`);
	await expect(detail(page).getByTestId('node-coming')).toBeVisible();
	await expect(preview(page)).toHaveCount(0);
	await expect(row(page, `${IMAGE}|`)).toHaveClass(/in-centre/);

	await finishRun(api, name);
	await page.reload();
	await expect(detail(page).getByTestId('node-coming')).toHaveCount(0);

	// An image: one plane of its coarsest level (the demo has two levels).
	await expect(preview(page)).toHaveAttribute('data-kind', 'picture');
	await expect(preview(page)).toHaveAttribute('data-state', 'shown');
	await expect(preview(page).getByTestId('preview-picture')).toHaveAttribute('data-width', '64');
	await expect(preview(page).getByTestId('preview-views')).toHaveCount(0);

	// A label: over its image, which "Image only" shows alone.
	await row(page, `${LABEL}|`).click();
	await expect(detail(page)).toHaveAttribute('data-key', `${LABEL}|`);
	await expect(preview(page)).toHaveAttribute('data-state', 'shown');
	await expect(preview(page).getByTestId('preview-views')).toBeVisible();
	await preview(page).getByRole('radio', { name: 'Image only' }).click();
	await expect(preview(page).locator('canvas.objects')).toBeHidden();
	await expect(row(page, `${LABEL}|`)).toHaveClass(/in-centre/);

	// The keys of the tree move the node of the centre; Escape goes back to the step.
	await row(page, `${LABEL}|`).click();
	await page.keyboard.press('ArrowUp');
	await expect(detail(page)).toHaveAttribute('data-key', `${IMAGE}|`);
	await expect(centre(page)).toHaveAttribute('data-show', 'node');
	await page.keyboard.press('ArrowDown');
	await expect(detail(page)).toHaveAttribute('data-key', `${LABEL}|`);
	await page.keyboard.press('Escape');
	await expect(centre(page)).toHaveAttribute('data-show', 'step');

	// An address that names a node shows it: the record of a link.
	await page.goto(`/projects/${name}?node=${encodeURIComponent(`${LABEL}|`)}`);
	await expect(centre(page)).toHaveAttribute('data-show', 'node');
	await expect(detail(page)).toHaveAttribute('data-key', `${LABEL}|`);

	// The step that made it, and its last run: the run and the log of its job.
	await expect(detail(page).getByTestId('node-step')).toHaveAttribute('data-step', 'segment');
	await expect(detail(page).locator('[data-testid="node-run-row"][data-made="true"]')).toBeVisible();
	await detail(page).getByTestId('node-run').click();
	await expect(centre(page)).toHaveAttribute('data-show', 'run');
	await expect(page).toHaveURL(/run=[0-9a-f-]+&job=[0-9a-f-]+/);
	await expect(page.getByTestId('log')).toBeVisible();
	await page.goBack();
	await expect(centre(page)).toHaveAttribute('data-show', 'node');
	await detail(page).locator('[data-testid="node-run-row"][data-made="true"]').getByRole('button').click();
	await expect(centre(page)).toHaveAttribute('data-show', 'run');
});

test('no picture of a level above the limit', async ({ page, request }) => {
	const name = 'node-view-large';
	const { folder } = await ranDemo(request, name);
	// The coarsest level of the image says that it is 4096 × 4096: the page reads its
	// metadata, and no chunk.
	const level = join(folder, IMAGE, '1', 'zarr.json');
	const metadata = JSON.parse(readFileSync(level, 'utf8'));
	writeFileSync(level, JSON.stringify({ ...metadata, shape: [4096, 4096] }));

	await openProject(page, name);
	await row(page, `${IMAGE}|`).click();
	await expect(preview(page)).toHaveAttribute('data-state', 'large');
	await expect(preview(page).getByTestId('preview-large')).toHaveAttribute('data-width', '4096');
	await expect(preview(page).getByTestId('preview-picture')).toHaveCount(0);
});

test('the first rows of a table in Parquet, and no rows of another format', async ({ page, request }) => {
	const name = 'node-view-table';
	const { api, folder } = await ranDemo(request, name);
	// A new threshold: the next run makes the label, and the table of it, again.
	const workflow = await api.get(`/datasets/${name}/workflow`);
	workflow.steps.find((step) => step.id === 'segment').parameters.threshold = 0.3;
	await api.put(`/datasets/${name}/workflow`, workflow);
	// The table of the image in Parquet, as ngio writes it (`tests/fixtures`: 120 rows
	// and 9 columns, written with hyparquet-writer).
	const table = join(folder, TABLE);
	const attributes = { backend: 'parquet', type: 'feature_table', table_version: '1', region: { path: '../labels/nuclei' } };
	writeFileSync(join(table, 'zarr.json'), JSON.stringify({ zarr_format: 3, node_type: 'group', attributes }));
	copyFileSync(join(import.meta.dirname, 'fixtures/features.parquet'), join(table, 'table.parquet'));

	await openProject(page, name);
	await row(page, `${TABLE}|`).click();
	await expect(centre(page)).toHaveAttribute('data-show', 'node');
	await expect(detail(page).getByTestId('node-mark')).toHaveAttribute('data-state', 'rerun');
	await expect(detail(page).getByTestId('node-next-run')).toHaveAttribute('data-state', 'rerun');
	// The next run makes it again, so it has no owner: its task tells the step that
	// made it, which the outline marks.
	await expect(outlineRow(page, 'Measure')).toHaveClass(/centre-related/);
	await expect(preview(page)).toHaveAttribute('data-kind', 'table');
	await expect(preview(page)).toHaveAttribute('data-state', 'shown');
	const rows = preview(page).getByTestId('preview-table');
	await expect(rows).toHaveAttribute('data-rows', '6');
	await expect(rows).toHaveAttribute('data-columns', '7');
	await expect(rows.locator('thead th').first()).toHaveText('label');
	await expect(rows.locator('tbody tr').first().locator('td').first()).toHaveText('1');

	// Another column, from the menu: the page reads it.
	await preview(page).getByTestId('preview-columns').click();
	await page.getByRole('menuitem', { name: /phase/ }).click();
	await expect(rows).toHaveAttribute('data-columns', '8');
	await expect(rows.locator('thead th').last()).toHaveText('phase');
	await expect(rows.locator('tbody tr').first().locator('td').last()).toHaveText('G1');

	// A write of the workflow makes the page read the nodes again: the preview is the
	// same, and reads nothing again (its columns stay).
	const reads = [];
	page.on('request', (one) => one.url().includes('/tables/') && reads.push(one.url()));
	workflow.steps.find((step) => step.id === 'segment').parameters.threshold = 0.35;
	await api.put(`/datasets/${name}/workflow`, workflow);
	await expect.poll(async () => (await page.getByTestId('lens-words').textContent()) ?? '').toContain('re-run');
	await page.waitForTimeout(1000);
	await expect(rows).toHaveAttribute('data-columns', '8');
	expect(reads).toEqual([]);

	// A table of regions in AnnData: no rows, and the record says why.
	await row(page, `${ROIS}|`).click();
	await expect(preview(page)).toHaveAttribute('data-state', 'format');
	await expect(preview(page).getByTestId('preview-format')).toHaveAttribute('data-format', 'anndata_v1');
});

test('the node view says the whole path of the node, from the folder of the dataset, and copies it', async ({ page, request, context }) => {
	const name = 'node-path';
	const api = await demo(request, name);
	const folder = (await api.get(`/datasets/${name}`)).folder;
	await context.grantPermissions(['clipboard-read', 'clipboard-write']);
	await openProject(page, name);

	await row(page, `${IMAGE}|`).click();
	const path = detail(page).getByTestId('node-path');
	await expect(path).toHaveText(`${folder}/${IMAGE}`);
	await expect(path).toHaveAttribute('data-absolute', `${folder}/${IMAGE}`);

	await detail(page).getByTestId('node-path-copy').click();
	await expect(detail(page).getByTestId('node-path-copy')).toHaveText('Copied');
	expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`${folder}/${IMAGE}`);
});

test('the lens picks the nodes that have a square in the colour of their step: "Show all" picks every node that a step made', async ({ page, request }) => {
	const name = 'node-step-colours';
	await ranDemo(request, name);
	await openProject(page, name);

	const square = (key) => row(page, key).locator('.dot.square');
	const fill = (key) => square(key).evaluate((found) => getComputedStyle(found).backgroundColor);
	// After the run, the next run changes no node: no square.
	await expectLens(page, 'next');
	await expect(row(page, `${LABEL}|`)).toBeVisible();
	await expect(page.locator('[data-testid="tree-row"] .dot.square')).toHaveCount(0);

	// "Show all": each node that a step made, in the colour of its step. A node that
	// no step made stays grey.
	await chooseLens(page, 'all');
	await expect(square(`${LABEL}|`)).toHaveCount(1);
	expect(await fill(`${LABEL}|`)).not.toBe(await fill(`${TABLE}|`));
	await expect(square('plate.zarr/A/1|')).toHaveCount(0);

	// "Outputs" of a step: its nodes alone, each with its mark.
	await outlineRow(page, 'Segment nuclei').click();
	await chooseLens(page, 'out');
	await expect(square(`${LABEL}|`)).toHaveCount(1);
	await expect(row(page, `${LABEL}|`)).toHaveClass(/marked/);
	await expect(square(`${TABLE}|`)).toHaveCount(0);
});
