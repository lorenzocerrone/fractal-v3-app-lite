// A run while it runs: the counts and the jobs move, the log of a running job grows,
// a stop of the user, and a failure of the framework with its banner.
import { test, expect } from '@playwright/test';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { demo, openProject, showRuns, showWorkflow, drawerTab, runButton, runState, runRow, jobs, expectRun } from './helpers.js';

const home = process.env.FRACTAL_LITE_UI_HOME;
const turn = (name, on) => (on ? writeFileSync(join(home, name), '') : rmSync(join(home, name), { force: true }));

test.afterEach(() => {
	turn('slow', false);
	turn('fail-apply', false);
});

test('a run that the page follows, a stop and a failure of the framework', async ({ page, request }) => {
	await demo(request, 'live', { columns: 2, fields: 2 });
	await openProject(page, 'live');
	await showRuns(page);

	// A slow run: jobs run, and the counts of convert move before the run ends.
	turn('slow', true);
	await runButton(page).click();
	await expect(runState(page)).toHaveAttribute('data-state', 'active');
	// The graph follows the run: the box of a step with jobs to end runs, with the
	// jobs of the step that ended of all of them, and a bar that fills.
	await page.getByTestId('outline-view').locator('[data-value="graph"]').click();
	const running = page.locator('[data-testid="dag-node"][data-state="running"]').first();
	await expect(running).toHaveAttribute('data-total', /^[1-9]\d*$/);
	await expect(running).toHaveAttribute('data-done', /^\d+$/);
	await expect(running.locator('.fill')).toBeAttached();
	await expect(runRow(page, 'convert').locator('td.live')).not.toHaveText('');
	await expect(runRow(page, 'convert').locator('td').nth(2)).not.toHaveText('', { timeout: 30_000 });
	await expect(runState(page)).toHaveAttribute('data-state', 'active');

	// The log of a job that runs: the panel follows it.
	const runningJob = jobs(page)
		.locator('tbody tr', { has: page.locator('.chip', { hasText: 'running' }) })
		.first();
	await runningJob.getByRole('button', { name: 'log' }).click();
	await expect(page.getByTestId('drawer')).toHaveAttribute('data-tab', 'log');
	await expect(page.getByTestId('log')).toContainText('the UI test makes this task slow');
	await drawerTab(page, 'run');

	// A stop of the user: the run stops with no error, and no banner.
	await expectRun(page, 'active');
	await runButton(page).click();
	await expect(runState(page)).toHaveAttribute('data-state', 'stopped');
	await expect(page.getByText('Stopped by the user')).toBeVisible();
	await expect(page.getByTestId('run-failed')).toHaveCount(0);

	// A failure of the framework: the apply fails. The banner stays when the page
	// shows another part.
	turn('slow', false);
	turn('fail-apply', true);
	await expect(runButton(page)).toBeEnabled();
	await runButton(page).click();
	const banner = page.getByTestId('run-failed');
	await expect(banner).toContainText('The framework failed');
	await expect(banner).toContainText('the UI test stops the apply');
	await expect(page.getByTestId('run-error')).toContainText('A system task or the runner failed');
	await showWorkflow(page);
	await expect(banner).toBeVisible();
	await banner.getByTestId('open-failed-run').click();
	await expect(page.getByTestId('run-error')).toBeVisible();

	// The next run goes on, and the banner goes away.
	turn('fail-apply', false);
	await expect(runButton(page)).toBeEnabled();
	await runButton(page).click();
	await expect(runState(page)).toHaveAttribute('data-state', 'complete');
	await expect(banner).toHaveCount(0);
	await drawerTab(page, 'plan');
	await expect(page.getByTestId('tab-plan')).toHaveAttribute('data-kind', 'nothing');
});
