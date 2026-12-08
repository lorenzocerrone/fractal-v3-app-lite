// A run while it runs: the counts and the jobs move, the log of a running job grows,
// a stop of the user, and a failure of the framework with its banner on every tab.
import { test, expect } from '@playwright/test';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const home = process.env.FRACTAL_LITE_UI_HOME;
const turn = (name, on) => (on ? writeFileSync(join(home, name), '') : rmSync(join(home, name), { force: true }));
const tab = (page, name) => page.locator('nav').getByRole('button', { name, exact: true });

async function dataset(request, name) {
	const { token } = await (await request.get('/api/session')).json();
	const headers = { 'x-fractal-token': token };
	const body = { name, rows: 'A', columns: 2, fields: 2 };
	expect((await request.post('/api/demo', { headers, data: body })).ok()).toBe(true);
	const scan = { scans: ['convert_init'] };
	expect((await request.post(`/api/datasets/${name}/scan`, { headers, data: scan })).ok()).toBe(true);
}

test.afterEach(() => {
	turn('slow', false);
	turn('fail-apply', false);
});

test('a run that the page follows, a stop and a failure of the framework', async ({ page, request }) => {
	await dataset(request, 'live');
	await page.goto('/');
	await page.getByLabel('dataset').selectOption('live');
	await tab(page, 'Runs').click();
	const runButton = page.getByRole('button', { name: 'Run', exact: true });
	const runCard = page.locator('section', { has: page.getByRole('heading', { name: /^Run \d+$/ }) });
	const row = (step) => runCard.locator('tbody tr', { has: page.getByRole('cell', { name: step, exact: true }) });

	// A slow run: jobs run, and the counts of convert move before the run ends.
	turn('slow', true);
	await runButton.click();
	await expect(runCard.locator('.chip').first()).toHaveText('active');
	await expect(row('convert').locator('td.live')).not.toHaveText('');
	await expect(row('convert').locator('td').nth(2)).not.toHaveText('', { timeout: 30_000 });
	await expect(runCard.locator('.chip').first()).toHaveText('active');

	// The log of a job that runs: the panel follows it.
	const jobs = page.locator('section', { has: page.getByRole('heading', { name: 'Jobs' }) });
	const runningJob = jobs.locator('tbody tr', { has: page.locator('.chip', { hasText: 'running' }) }).first();
	await runningJob.getByRole('button', { name: 'log' }).click();
	await expect(page.getByTestId('log')).toContainText('the UI test makes this task slow');

	// A stop of the user: the run stops with no error, and no banner.
	await page.getByRole('button', { name: 'Stop' }).click();
	await expect(runCard.locator('.chip').first()).toHaveText('stopped');
	await expect(page.getByText('Stopped by the user')).toBeVisible();
	await expect(page.getByTestId('run-failed')).toHaveCount(0);

	// A failure of the framework: the apply fails. The banner is on every tab.
	turn('slow', false);
	turn('fail-apply', true);
	await runButton.click();
	const banner = page.getByTestId('run-failed');
	await expect(banner).toContainText('The framework failed');
	await expect(banner).toContainText('the UI test stops the apply');
	await expect(page.getByTestId('run-error')).toContainText('A system task or the runner failed');
	await tab(page, 'Workflow').click();
	await expect(banner).toBeVisible();
	await banner.getByRole('button', { name: 'open the run' }).click();
	await expect(page.getByTestId('run-error')).toBeVisible();

	// The next run goes on, and the banner goes away.
	turn('fail-apply', false);
	await runButton.click();
	await expect(runCard.locator('.chip').first()).toHaveText('complete');
	await expect(banner).toHaveCount(0);
	await expect(page.getByText('a run changes nothing')).toBeVisible();
});
