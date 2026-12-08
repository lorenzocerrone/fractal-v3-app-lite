// The runs of a dataset come in pages of 50: the page loads more on demand.
import { test, expect } from '@playwright/test';

test('the runs come in pages', async ({ page, request }) => {
	const { token } = await (await request.get('/api/session')).json();
	const headers = { 'x-fractal-token': token };
	const name = 'pages';
	await request.post('/api/demo', { headers, data: { name, rows: 'A', columns: 1, fields: 1 } });
	await request.post(`/api/datasets/${name}/scan`, { headers, data: { scans: ['convert_init'] } });
	// 60 runs: the first does the work, the others find nothing to do.
	for (let i = 0; i < 60; i++) {
		const answer = await request.post(`/api/datasets/${name}/runs`, { headers });
		expect(answer.ok()).toBe(true);
		const { run } = await answer.json();
		await expect.poll(async () => (await (await request.get(`/api/runs/${run}`)).json()).state).toBe('complete');
	}
	await page.goto('/');
	await page.getByLabel('dataset').selectOption(name);
	await page.locator('nav').getByRole('button', { name: 'Runs', exact: true }).click();
	const rows = page.getByTestId('runs').locator('tbody tr');
	await expect(rows).toHaveCount(50);
	await page.getByRole('button', { name: 'load more runs' }).click();
	await expect(rows).toHaveCount(60);
	await expect(page.getByRole('button', { name: 'load more runs' })).toHaveCount(0);
});
