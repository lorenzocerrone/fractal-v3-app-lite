// The workspace of a project: the workflow, the dataset and the runs in one page.
// The address holds what the user selected, and the run button says what the next
// run does before it starts.
import { test, expect } from '@playwright/test';
import { demo, openProject, openStep, outlineRow, runButton } from './helpers.js';

const editorOf = (page, name) => page.getByTestId('step-editor').getByRole('heading', { name });
const tree = (page) => page.getByTestId('tree');

test('one page for a project: the selection in the address, and a run button that says what it does', async ({
	page,
	request
}) => {
	const name = 'workspace';
	await demo(request, name, { rows: 'AB', columns: 2, fields: 2 }, false);
	await openProject(page, name);

	// No scan has probed: no run can start, and the way to go on is beside the button.
	await expect(runButton(page)).toHaveText(/Cannot run · 1 reason/);
	await expect(runButton(page)).toBeDisabled();
	await page.getByRole('button', { name: 'scan now' }).click();
	await expect(runButton(page)).toHaveText(/Run · 28 jobs/);
	await expect(outlineRow(page, 'Convert')).toContainText('8 to run');
	await expect(outlineRow(page, 'Well table')).toContainText('4 waiting');

	// The first step is in the editor. A step of the outline goes in the editor and in
	// the address: back and a reload keep it.
	await expect(editorOf(page, 'Convert')).toBeVisible();
	await openStep(page, 'Segment nuclei');
	await expect(page).toHaveURL(/\?step=segment$/);
	await page.waitForTimeout(600); // a place of its own in the history
	await openStep(page, 'Measure');
	await expect(page).toHaveURL(/\?step=measure$/);
	await page.goBack();
	await expect(page).toHaveURL(/\?step=segment$/);
	await expect(editorOf(page, 'Segment nuclei')).toBeVisible();
	await page.reload();
	await expect(editorOf(page, 'Segment nuclei')).toBeVisible();
	await expect(outlineRow(page, 'Segment nuclei')).toHaveAttribute('aria-current', 'true');

	// A narrow window has room for the editor and one pane: the outline and the
	// dataset fold to rails, and the one that the user opens takes the place of the
	// other. A wide window comes back as it was.
	await page.setViewportSize({ width: 820, height: 720 });
	await expect(page.getByTestId('outline-rail')).toBeVisible();
	await expect(page.getByTestId('dataset-rail')).toBeVisible();
	await expect(editorOf(page, 'Segment nuclei')).toBeInViewport();
	await page.getByTestId('dataset-rail').click();
	await expect(tree(page)).toBeInViewport();
	await expect(page.getByTestId('outline-rail')).toBeVisible();
	await page.getByTestId('outline-rail').click();
	await expect(outlineRow(page, 'Measure')).toBeInViewport();
	await expect(page.getByTestId('dataset-rail')).toBeVisible();
	await expect(tree(page)).toHaveCount(0);
	await page.setViewportSize({ width: 1280, height: 720 });
	await expect(tree(page)).toBeInViewport();
	await expect(outlineRow(page, 'Measure')).toBeInViewport();
	await expect(page.getByTestId('outline-rail')).toHaveCount(0);

	// A run opens the runs, and the page follows it to its end. The page stays as high
	// as the window: the tree of the dataset scrolls in its pane.
	await runButton(page).click();
	await expect(page.getByTestId('drawer')).toHaveAttribute('data-open', 'true');
	await expect(page.getByTestId('run-state')).toHaveText('complete');
	await expect(runButton(page)).toHaveText(/Nothing to run/);
	await expect(runButton(page)).toBeDisabled();
	await expect(outlineRow(page, 'Measure')).toContainText('8 exist');
	await expect(page.getByTestId('run-status')).toBeInViewport();
	await expect(page.getByTestId('node-detail')).toBeInViewport();

	// A node of the tree goes in the address too.
	await tree(page).locator('.node', { hasText: 'nuclei' }).first().click();
	await expect(page).toHaveURL(/node=/);
	await expect(page.getByTestId('node-detail')).toContainText('nuclei');
	await page.reload();
	await expect(page.getByTestId('node-detail')).toContainText('nuclei');
	await expect(editorOf(page, 'Segment nuclei')).toBeVisible();

	// A workflow without its last step no longer requires the tables of the wells. The
	// button says that the run deletes them, the tree marks them, and the run asks
	// first. The tree draws the rows of its window: with "only these" it holds the
	// marked nodes, and the nodes above them.
	const lens = page.getByTestId('lens');
	const words = page.getByTestId('lens-words');
	const wellTables = tree(page).locator('.node[data-mark="deleted"]');
	const editor = await openStep(page, 'Well table');
	await lens.selectOption('out');
	await expect(words).toHaveText('4 nodes of well_table.');
	await editor.getByRole('button', { name: 'remove', exact: true }).click();
	await expect(runButton(page)).toHaveText(/Run · deletes 4/);
	await lens.selectOption('next');
	await page.getByTestId('lens-only').check();
	await expect(words).toHaveText('The next run: 4 deleted.');
	await expect(wellTables).toHaveCount(4);
	await runButton(page).click();
	const question = page.getByTestId('run-confirm');
	await expect(question).toContainText('This run deletes 4 nodes');
	await question.getByRole('button', { name: 'Cancel' }).click();
	await expect(question).toHaveCount(0);
	await expect(wellTables).toHaveCount(4);

	await runButton(page).click();
	await page.getByTestId('run-confirm').getByRole('button', { name: /Run, and delete 4 nodes/ }).click();
	await expect(runButton(page)).toHaveText(/Nothing to run/);
	await expect(words).toHaveText('The next run changes no node.');
	await expect(wellTables).toHaveCount(0);
	await expect(tree(page).locator('.node', { hasText: 'well_table' })).toHaveCount(0);
});
