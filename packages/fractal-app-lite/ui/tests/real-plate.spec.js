// The real plate through the page, as a user does it: a dataset folder, the two task
// packages, the workflow from a file, the scan, the run, and the table of
// measurements. The plate is not in the repository: `FRACTAL_REAL_DATA` names the
// folder of one CellVoyager acquisition, and the test is skipped with no variable.
// Never in CI. Run it with:
//
//     FRACTAL_REAL_DATA=<folder with MeasurementData.mlf> pixi run -e app ui-test-real
import { test, expect } from '@playwright/test';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { drawerTab, newProject, openProject, outlineRow, pixels, projectPath, runButton, showDataset, showRuns, showTasks } from './helpers.js';

const RAW = process.env.FRACTAL_REAL_DATA;
const CONVERTER = { package: 'cellvoyager-converter', version: '0.1.0' };
const ANALYSIS = { package: 'basic-analysis-tasks', version: '0.1.0' };
const IMAGES = { from: [{ step: 'convert', output: 'image' }] };

// The workflow of tests/test_real_plate.py.
const workflow = () => ({
	scans: [
		{
			id: 'convert_init',
			task: { ...CONVERTER, name: 'convert_cellvoyager_init' },
			parameters: { acquisition_path: RAW, plate_name: 'plate' }
		}
	],
	steps: [
		{
			id: 'convert',
			name: 'Convert',
			task: { ...CONVERTER, name: 'convert_cellvoyager_compute' },
			parameters: { levels: 3 },
			primary: { from: [{ scan: 'convert_init', output: 'unit' }] }
		},
		{
			id: 'segment',
			name: 'Segment',
			task: { ...ANALYSIS, name: 'threshold_segmentation' },
			parameters: { label_name: 'objects', channel: { index: 0 }, threshold: null },
			primary: IMAGES
		},
		{
			id: 'measure',
			name: 'Measure',
			task: { ...ANALYSIS, name: 'measure_features' },
			parameters: { table_name: 'features' },
			primary: IMAGES,
			secondary: { label: { related: [{ type: 'derived_from', from: [{ step: 'segment', output: 'label' }] }] } }
		}
	]
});

test.skip(!RAW, 'FRACTAL_REAL_DATA names no acquisition');
test.setTimeout(30 * 60_000);

test('a real plate from raw files to a table of measurements, in the page', async ({ page, request }, info) => {
	const name = `real-${Date.now()}`;
	const folder = mkdtempSync(join(tmpdir(), 'fractal-real-plate-'));
	await page.goto('/');

	// A project on a new folder.
	await newProject(page, { title: name, parent: folder, folder: 'screen' });
	await expect(page.getByTestId('project-name')).toHaveText(name);

	// The two task packages, by their command.
	// Each one has an environment of its own, which the page found.
	await showTasks(page);
	for (const command of [CONVERTER.package, ANALYSIS.package]) {
		const found = page.getByTestId('found-package').filter({ has: page.getByText(command, { exact: true }) });
		await expect(found).toContainText('in an environment of its own');
		await found.getByRole('button', { name: 'Register' }).click();
		await expect(page.getByTestId('package-detail').getByRole('heading', { name: command, exact: true })).toBeVisible();
		await expect(page.getByTestId('package-state')).toHaveText('ready');
	}

	// The workflow from a file.
	await openProject(page, name);
	const file = info.outputPath('real-plate.json');
	writeFileSync(file, JSON.stringify(workflow(), null, 1));
	await page.getByTestId('import-file').setInputFiles(file);
	await page.getByRole('button', { name: 'Use it' }).click();
	await expect(outlineRow(page, 'Measure')).toBeVisible();
	await expect.poll(async () => (await (await request.get(`/api/datasets/${name}/workflow`)).json()).steps?.length).toBe(3);

	// The scan finds the wells, and the run converts, segments and measures each image.
	await showRuns(page);
	await page.getByRole('button', { name: 'scan now' }).click();
	await expect(runButton(page)).toBeEnabled({ timeout: 5 * 60_000 });
	const nodes = await (await request.get(`/api/datasets/${name}/nodes`)).json();
	const wells = nodes.filter((node) => node.type === 'well').length;
	expect(wells).toBeGreaterThan(0);
	await runButton(page).click();
	await drawerTab(page, 'history');
	const runs = page.getByTestId('runs');
	const last = runs.locator('tbody tr').first();
	await expect(last).toContainText('complete', { timeout: 25 * 60_000 });
	await expect(last.locator('td').nth(5)).toHaveText(String(3 * wells)); // done: one job a step and image
	await expect(last.locator('td').nth(6)).toHaveText(''); // failed: none
	await drawerTab(page, 'plan');
	await expect(page.getByText('a run changes nothing')).toBeVisible();

	// The table of measurements is a node of the dataset.
	await showDataset(page);
	await expect(page.locator('.node', { hasText: 'features' }).first()).toBeVisible();
	const after = await (await request.get(`/api/datasets/${name}/nodes`)).json();
	expect(after.filter((node) => node.type === 'label')).toHaveLength(wells);
	expect(after.filter((node) => node.path.endsWith('/tables/features')).length).toBe(wells);

	// The viewer in the page: a plane of an image with its channels in their colours,
	// and the objects of the segmentation over it.
	const image = after.find((node) => node.type === 'image');
	await page.goto(`${projectPath(name)}?node=${encodeURIComponent(`${image.path}|`)}`);
	const canvas = page.getByTestId('viewer-canvas');
	await expect(canvas).toHaveAttribute('data-drawn', /^\d+\/\d+\/\d+$/);
	expect(await page.getByTestId('viewer-channel').count()).toBeGreaterThan(0);
	const drawn = await pixels(canvas);
	expect(drawn.most).toBeGreaterThan(0);
	expect(drawn.filled).toBe(drawn.width * drawn.height);
	await page.getByTestId('viewer-overlay').selectOption({ index: 1 });
	await expect(page.getByTestId('viewer-objects')).toHaveText(/in this plane$/);
	expect((await pixels(page.getByTestId('viewer-labels'))).width).toBeGreaterThan(1);
	// The plate: a picture for each well.
	const plate = after.find((node) => node.type === 'plate');
	await page.goto(`${projectPath(name)}?node=${encodeURIComponent(`${plate.path}|`)}`);
	const cells = page.getByTestId('viewer-cell');
	await expect(cells).toHaveCount(wells);
	await expect.poll(() => cells.locator('img').evaluateAll((all) => all.filter((one) => one.naturalWidth > 0).length)).toBe(wells);
	await expect(page.getByTestId('viewer-error')).toHaveCount(0);
});
