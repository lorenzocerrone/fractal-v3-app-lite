// The demo story: create the demo, scan, run, change a parameter and read the plan
// of the next run.
import { test, expect } from '@playwright/test';
import { showRuns, showWorkflow, drawerTab, runButton, runState, openStep, planRow } from './helpers.js';

test('the demo story', async ({ page }) => {
	// The first page is the list of the projects, and the new project opens.
	await page.goto('/');
	await expect(page).toHaveURL(/\/projects$/);
	// With no project yet, the page lists the demo projects; later, the dialog of a new
	// project does. The story is the one of the engine test.
	const demo = page.getByTestId('demo-engine').getByRole('button');
	const add = page.getByRole('button', { name: '+ New project' });
	await expect(demo.or(add).first()).toBeVisible();
	if (!(await demo.isVisible())) {
		await add.click();
		await page.getByTestId('show-demos').click();
	}
	await demo.click();
	await expect(page).toHaveURL(/\/projects\/demo(-\d+)?$/);

	// The scan: the page asks for it before the first run.
	await showRuns(page);
	const scanNow = page.getByTestId('scan-now');
	await expect
		.poll(async () => (await scanNow.isVisible()) || (await runButton(page).isEnabled()))
		.toBe(true);
	if (await scanNow.isVisible()) await scanNow.click();
	await expect(runButton(page)).toBeEnabled();

	// The first run creates every node.
	await runButton(page).click();
	await expect(runState(page)).toHaveAttribute('data-state', 'complete');
	await drawerTab(page, 'history');
	const runs = page.getByTestId('runs');
	await expect(runs.locator('tbody tr').first().locator('[data-state="complete"]')).toBeVisible();
	await drawerTab(page, 'plan');
	await expect(page.getByTestId('tab-plan')).toHaveAttribute('data-kind', 'nothing');

	// A new threshold: the plan shows jobs of the segmentation, and no convert.
	await showWorkflow(page);
	const card = await openStep(page, 'Segment nuclei');
	await card.locator('#p-threshold').fill('0.6');
	await card.locator('#p-threshold').blur();
	await drawerTab(page, 'plan');
	await expect(planRow(page, 'segment').locator('td').nth(1)).not.toHaveText('');
	await expect(planRow(page, 'convert').locator('td').nth(1)).toHaveText('');

	// The second run, and then nothing to do.
	await expect(runButton(page)).toBeEnabled();
	await runButton(page).click();
	await expect(page.getByTestId('run-detail').getByRole('heading', { name: 'Run 2' })).toBeVisible();
	await expect(runState(page)).toHaveAttribute('data-state', 'complete');
	await drawerTab(page, 'history');
	const last = runs.locator('tbody tr').first();
	await expect(last.locator('td').first()).toHaveText('2');
	await expect(last.locator('[data-state="complete"]')).toBeVisible();
	await drawerTab(page, 'plan');
	await expect(page.getByTestId('tab-plan')).toHaveAttribute('data-kind', 'nothing');
});
