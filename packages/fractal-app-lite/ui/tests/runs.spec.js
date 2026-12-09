// The runs of a dataset come in pages of 50: the page loads more on demand.
import { test, expect } from '@playwright/test';
import { demo, finishRun, openProject, drawerTab } from './helpers.js';

test('the runs come in pages', async ({ page, request }) => {
	const name = 'pages';
	const api = await demo(request, name);
	// 60 runs: the first does the work, the others find nothing to do.
	for (let i = 0; i < 60; i++) await finishRun(api, name);
	await openProject(page, name);
	await drawerTab(page, 'history');
	const rows = page.getByTestId('runs').locator('tbody tr');
	await expect(rows).toHaveCount(50);
	await page.getByRole('button', { name: 'load more runs' }).click();
	await expect(rows).toHaveCount(60);
	await expect(page.getByRole('button', { name: 'load more runs' })).toHaveCount(0);

	// A new read of the project keeps every run, and offers no page that does not
	// exist: the list is exactly as long as what the page asked for.
	await page.getByRole('button', { name: 'Sync' }).click();
	await expect(page.getByText('The sync read')).toBeVisible();
	await expect(rows).toHaveCount(60);
	await expect(page.getByRole('button', { name: 'load more runs' })).toHaveCount(0);
});
