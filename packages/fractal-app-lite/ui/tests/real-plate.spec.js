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
import { drawerTab, drawn, newProject, openProject, outlineRow, projectPath, runButton, showDataset, showRuns, showTasks } from './helpers.js';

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
		await expect(found).toHaveAttribute('data-environment', 'own');
		await found.getByRole('button', { name: 'Register' }).click();
		await expect(page.getByTestId('package-detail').getByRole('heading', { name: command, exact: true })).toBeVisible();
		await expect(page.getByTestId('package-state')).toHaveAttribute('data-state', 'ok');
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
	await page.getByTestId('scan-now').click();
	await expect(runButton(page)).toBeEnabled({ timeout: 5 * 60_000 });
	const nodes = await (await request.get(`/api/datasets/${name}/nodes`)).json();
	const wells = nodes.filter((node) => node.type === 'well').length;
	expect(wells).toBeGreaterThan(0);
	await runButton(page).click();
	await drawerTab(page, 'history');
	const runs = page.getByTestId('runs');
	const last = runs.locator('tbody tr').first();
	await expect(last.locator('[data-state="complete"]')).toBeVisible({ timeout: 25 * 60_000 });
	await expect(last.locator('td').nth(5)).toHaveText(String(3 * wells)); // done: one job a step and image
	await expect(last.locator('td').nth(6)).toHaveText(''); // failed: none
	await drawerTab(page, 'plan');
	await expect(page.getByTestId('tab-plan')).toHaveAttribute('data-kind', 'nothing');

	// The table of measurements is a node of the dataset.
	await showDataset(page);
	await expect(page.locator('.node', { hasText: 'features' }).first()).toBeVisible();
	const after = await (await request.get(`/api/datasets/${name}/nodes`)).json();
	expect(after.filter((node) => node.type === 'label')).toHaveLength(wells);
	expect(after.filter((node) => node.path.endsWith('/tables/features')).length).toBe(wells);

	// The viewer: vizarr in a window of its own, on an image with its channels, and
	// then on its label, which opens the image with the objects over it.
	const image = after.find((node) => node.type === 'image');
	const label = after.find((node) => node.type === 'label' && node.parent?.path === image.path);
	await page.goto(`${projectPath(name)}?node=${encodeURIComponent(`${image.path}|`)}`);
	const [view] = await Promise.all([page.context().waitForEvent('page'), page.getByTestId('open-vizarr').click()]);
	const vizarr = view.getByTestId('vizarr');
	await expect(vizarr.getByRole('checkbox', { name: `Toggle label ${label.name}` })).not.toBeChecked();
	await expect.poll(async () => (await drawn(view)).bright).toBeGreaterThan(500);
	await page.goto(`${projectPath(name)}?node=${encodeURIComponent(`${label.path}|`)}`);
	await page.getByTestId('open-vizarr').click();
	await expect(view.getByTestId('view-label')).toHaveText(`Label ${label.name}`);
	await expect(view.getByTestId('view-label')).toHaveAttribute('data-state', 'on');
	await expect(view.getByTestId('view-node')).toHaveText(image.path);
	await expect(vizarr.getByRole('checkbox', { name: `Toggle label ${label.name}` })).toBeChecked();
	await expect(view.getByTestId('view-error')).toHaveCount(0);
});
