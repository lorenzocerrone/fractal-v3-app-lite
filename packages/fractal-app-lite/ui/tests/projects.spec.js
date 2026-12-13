// The projects: a new one on a folder that the user chooses, its title and its
// description, a copy, its file, and its removal. The folders are below a folder of
// the test, on the machine of the server.
import { test, expect } from '@playwright/test';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, readFileSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { demo, finishRun, newProject, outlineRow, runDetail, expectRun } from './helpers.js';

const row = (page, name) => page.locator(`[data-testid=project-row][data-name="${name}"]`);

test('a project from a folder to its removal', async ({ page, request }, info) => {
	const place = realpathSync(mkdtempSync(join(tmpdir(), 'fractal-projects-')));
	mkdirSync(join(place, 'used'));
	writeFileSync(join(place, 'used', 'notes.txt'), 'x');
	const api = await demo(request, 'source', { rows: 'A', columns: 2, fields: 1 });
	await finishRun(api, 'source');

	// The list says how big a project is, and what its last run did.
	await page.goto('/projects');
	const source = row(page, 'source');
	await expect(source).toContainText('4 steps · 1 scan');
	await expect(source).toContainText('1 plate · 2 wells · 2 images · 2 labels · 6 tables');
	await expect(source.locator('[data-state="complete"]')).toContainText('Run 1');

	// A new project: the server checks the folder while the user chooses it.
	await page.getByRole('button', { name: '+ New project' }).click();
	const dialog = page.getByTestId('new-project');
	const create = dialog.getByRole('button', { name: 'Create', exact: true });
	const plan = dialog.getByTestId('project-plan');
	await expect(create).toBeDisabled();
	await dialog.getByTestId('project-title-input').fill('Plate 12, DAPI');
	const path = dialog.getByLabel('the path of the folder');
	await path.fill(join(place, 'nothing'));
	await path.press('Enter');
	await expect(dialog.getByTestId('folder-error')).toContainText('no folder');
	await path.fill(place);
	await path.press('Enter');
	await expect(dialog.getByTestId('folder-entry').locator('.name')).toHaveText(['used']);
	// The name of the folder comes from the title.
	await expect(dialog.getByLabel('the name of the new folder')).toHaveValue('Plate-12-DAPI');
	await expect(plan).toContainText(`Creates the folder ${join(place, 'Plate-12-DAPI')}`);
	await expect(create).toBeEnabled();

	// A folder with other content is refused, until the user asks for it.
	await dialog.getByTestId('folder-entry').click();
	await dialog.getByLabel('this folder itself').check();
	await expect(plan).toContainText('holds 1 entries and no dataset');
	await expect(create).toBeDisabled();
	await dialog.getByLabel(/Make a dataset there/).check();
	await expect(plan).toContainText('Makes a dataset in');
	await expect(create).toBeEnabled();

	// Back to a new folder, with the workflow of another project.
	await dialog.getByRole('button', { name: 'the folder above' }).click();
	await dialog.getByLabel('a new folder here, with the name').check();
	await dialog.getByLabel('the project to copy').selectOption('source');
	await expect(plan).toContainText(`Creates the folder ${join(place, 'Plate-12-DAPI')}`);
	await create.click();
	await expect(page).toHaveURL(/\/projects\/Plate-12-DAPI$/);
	await expect(page.getByTestId('project-title')).toHaveText('Plate 12, DAPI');
	await expect(page.getByTestId('project-name')).toHaveText('Plate-12-DAPI');
	await expect(outlineRow(page, 'Well table')).toBeVisible();
	await expectRun(page, 'refused');
	expect(existsSync(join(place, 'Plate-12-DAPI', 'fractal_dataset.json'))).toBe(true);
	expect(existsSync(join(place, 'used', 'fractal_dataset.json'))).toBe(false);

	// The title and the description change from the bar of the project.
	await page.getByTestId('project-title').click();
	const edit = page.getByTestId('edit-project');
	await edit.getByLabel('the title of the project').fill('Plate 12');
	await edit.getByLabel('the description of the project').fill('DAPI and GFP, first pass');
	await edit.getByRole('button', { name: 'Save' }).click();
	await expect(edit).toHaveCount(0);
	await expect(page.getByTestId('project-title')).toHaveText('Plate 12');
	await expect(page.getByTestId('project-name')).toHaveText('Plate-12-DAPI');

	// The project that the user opened last is the first of the list.
	await page.getByRole('link', { name: 'Projects', exact: true }).click();
	const rows = page.getByTestId('project-row');
	await expect(rows.first()).toContainText('Plate 12');
	await expect(rows.first()).toContainText('DAPI and GFP, first pass');
	await expect(rows.first()).toContainText('no data yet');
	await page.getByTestId('project-filter').fill('gfp');
	await expect(rows).toHaveCount(1);
	await page.getByTestId('project-filter').fill('');

	// The project as a file.
	const download = page.waitForEvent('download');
	await rows.first().getByTestId('export-project').click();
	const saved = info.outputPath('project.json');
	await (await download).saveAs(saved);
	const file = JSON.parse(readFileSync(saved, 'utf8'));
	expect(file.format).toBe('fractal-lite-project/1');
	expect(file.title).toBe('Plate 12');
	expect(file.workflow.steps).toHaveLength(4);

	// A new project from the file takes its title; the next folder is beside the last.
	await page.getByRole('button', { name: '+ New project' }).click();
	await dialog.getByTestId('project-file').setInputFiles(saved);
	await expect(dialog.getByTestId('project-title-input')).toHaveValue('Plate 12');
	await expect(dialog.getByLabel('the path of the folder')).toHaveValue(place);
	await expect(plan).toContainText(`Creates the folder ${join(place, 'Plate-12')}`);
	await expect(plan).toContainText('The name of the dataset is Plate-12.');
	await create.click();
	await expect(page).toHaveURL(/\/projects\/Plate-12$/);
	await expect(outlineRow(page, 'Segment nuclei')).toBeVisible();

	// The last run of a project is a link from the list to the run.
	await page.goto('/projects');
	await row(page, 'source').getByRole('link', { name: /Run 1/ }).click();
	await expect(page).toHaveURL(/\/projects\/source\?show=run&run=/);
	await expect(runDetail(page)).toContainText('Run 1');

	// A removed project leaves its folder as it is.
	await page.goto('/projects');
	await row(page, 'Plate-12').getByTestId('remove-project').click();
	await row(page, 'Plate-12').getByRole('button', { name: 'Remove', exact: true }).click();
	await expect(row(page, 'Plate-12')).toHaveCount(0);
	await expect(row(page, 'Plate-12-DAPI')).toHaveCount(1);
	expect(existsSync(join(place, 'Plate-12', 'fractal_dataset.json'))).toBe(true);
});

test('a path that the user writes while the first list of the folders is on its way stays', async ({ page }) => {
	// The first list waits, as on a slow place, until the test has written a path.
	let release;
	const held = new Promise((resolve) => (release = resolve));
	let lists = 0;
	await page.route(/\/api\/fs(\?|$)/, async (route) => {
		if (lists++ === 0) await held;
		await route.continue();
	});
	await page.goto('/projects');
	await page.getByRole('button', { name: '+ New project' }).click();
	const dialog = page.getByTestId('new-project');
	const path = dialog.getByLabel('the path of the folder');
	await path.fill('/no/such/folder');
	release();
	// The picker shows the folder where it opens, and the text of the user stays.
	await expect(dialog.getByRole('button', { name: 'home', exact: true })).toBeVisible();
	await expect(path).toHaveValue('/no/such/folder');
	await path.press('Enter');
	await expect(dialog.getByTestId('folder-error')).toContainText('no folder /no/such/folder');
	await expect(path).toHaveValue('/no/such/folder');
});

test('a run of another project is in view from every page', async ({ page, request }) => {
	const api = await demo(request, 'watched', { rows: 'A', columns: 1, fields: 1 });
	await page.goto('/tasks');
	const toggle = page.getByTestId('activity');
	await toggle.click();
	const panel = page.getByTestId('activity-panel');
	await expect(panel.getByTestId('activity-idle')).toBeVisible();
	const run = await finishRun(api, 'watched');
	const line = panel.getByRole('link', { name: /watched/ }).first();
	await expect(line.locator('[data-state="complete"]')).toContainText('Run 1');
	await line.click();
	await expect(page).toHaveURL(new RegExp(`/projects/watched\\?show=run&run=${run}$`));
	await expect(panel).toHaveCount(0);
	await expect(page.getByTestId('centre')).toHaveAttribute('data-show', 'run');
	await expect(runDetail(page)).toContainText('Run 1');
});

test('an address of no project says so', async ({ page }) => {
	await page.goto('/projects/no-such-project?step=x');
	await expect(page.getByTestId('no-project')).toContainText('No project no-such-project');
	await page.getByRole('link', { name: 'Go to the projects' }).click();
	await expect(page).toHaveURL(/\/projects$/);
});
