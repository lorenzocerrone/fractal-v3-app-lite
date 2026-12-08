// The demo story: create the demo, scan, run, change a parameter and read the gate.
import { test, expect } from '@playwright/test';

const tab = (page, name) => page.locator('nav').getByRole('button', { name, exact: true });

test('the demo story', async ({ page }) => {
	await page.goto('/');
	await page.getByRole('button', { name: 'Create the demo dataset' }).click();
	await expect(tab(page, 'Runs')).toBeVisible();

	// The scan: the gate asks for it before the first run.
	await tab(page, 'Runs').click();
	const scanNow = page.getByRole('button', { name: 'scan now' });
	if (await scanNow.isVisible()) await scanNow.click();
	const runButton = page.getByRole('button', { name: 'Run', exact: true });
	await expect(runButton).toBeEnabled();

	// The first run creates every node.
	await runButton.click();
	const runs = page.locator('section', { has: page.getByRole('heading', { name: 'Runs', exact: true }) });
	await expect(runs.locator('tbody tr').first()).toContainText('complete');
	await expect(page.getByText('a run changes nothing')).toBeVisible();

	// A new threshold: the gate shows jobs of the segmentation, and no convert.
	await tab(page, 'Workflow').click();
	await page.getByRole('heading', { name: 'Segment nuclei' }).click();
	await page.locator('#p-threshold').fill('0.6');
	await tab(page, 'Runs').click();
	const gate = page.locator('section.gate');
	const row = (step) => gate.locator('tbody tr', { has: page.getByRole('cell', { name: step, exact: true }) });
	await expect(row('segment').locator('td').nth(1)).not.toHaveText('');
	await expect(row('convert').locator('td').nth(1)).toHaveText('');

	// The second run, and then nothing to do.
	await runButton.click();
	const last = runs.locator('tbody tr').first();
	await expect(last.locator('td').first()).toHaveText('2');
	await expect(last).toContainText('complete');
	await expect(page.getByText('a run changes nothing')).toBeVisible();
});
