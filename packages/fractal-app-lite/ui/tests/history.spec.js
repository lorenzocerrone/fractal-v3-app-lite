// The runs of a project in their drawer: the plan of the next run, one run with its
// jobs, the log of a job, and every run. A run keeps the workflow that it used: the
// page says what changed since, and brings it back.
import { test, expect } from '@playwright/test';
import { demo, finishRun, openProject, openStep, show, planRow, runDetail, runState, jobs, expectLens } from './helpers.js';

const NAME = 'history';
const stored = async (request) => (await request.get(`/api/datasets/${NAME}/workflow`)).json();

test('the workflow of a run, what changed since, and the way back', async ({ page, request }) => {
	const api = await demo(request, NAME, { rows: 'A', columns: 2, fields: 1 });
	await finishRun(api, NAME);
	await openProject(page, NAME);

	// The status line of the runs says what the next run does and how the last run
	// ended, and offers the history.
	const bar = page.getByTestId('run-status');
	await expect(bar).toHaveAttribute('data-kind', 'nothing');
	await expect(bar.getByTestId('status-run')).toContainText('Run 1');
	await expect(bar.getByTestId('status-run')).toHaveAttribute('data-state', 'complete');
	await expect(bar.getByTestId('status-history')).toHaveAttribute('data-count', '1');

	// The run: its workflow is the workflow now.
	await show(page, 'run');
	await expect(runState(page)).toHaveAttribute('data-state', 'complete');
	await expect(page.getByTestId('run-workflow-same')).toBeVisible();
	await expect(jobs(page).locator('tbody tr')).toHaveCount(8);

	// The results of the run in the explorer: the plate, on the table that Measure made
	// in each image. The record of that table opens the explorer on it too.
	const results = page.getByTestId('explore-results');
	await expect(results).toHaveAttribute('data-table', 'images:nuclei');
	await expect(results).toHaveAttribute('href', /^\/explorer\/#app=history&node=plate\.zarr&table=images%3Anuclei$/);
	await page.goto(`/projects/${NAME}?node=${encodeURIComponent('plate.zarr/A/1/0/tables/nuclei|')}`);
	const explore = page.getByTestId('node-detail').getByTestId('open-explorer');
	await expect(explore).toHaveAttribute('data-table', 'images:nuclei');
	await expect(explore).toHaveAttribute('href', '/explorer/#app=history&node=plate.zarr%2FA%2F1%2F0&table=images%3Anuclei');
	// A table of regions is not one that the explorer reads: its record has no link.
	await page.goto(`/projects/${NAME}?node=${encodeURIComponent('plate.zarr/A/1/0/tables/nuclei_ROI_table|')}`);
	await expect(page.getByTestId('node-detail')).toContainText('nuclei_ROI_table');
	await expect(page.getByTestId('node-detail').getByTestId('open-explorer')).toHaveCount(0);

	// A new threshold and a step less. The plan says what the next run does, and a
	// row of the plan leads to its step.
	const editor = await openStep(page, 'Segment nuclei');
	await editor.locator('#p-threshold').fill('0.3');
	await editor.locator('#p-threshold').blur();
	await (await openStep(page, 'Well table')).getByRole('button', { name: 'Remove', exact: true }).click();
	await show(page, 'plan');
	await expect(planRow(page, 'segment').locator('td[data-state="torun"]')).toHaveText('2');
	const group = (name) => page.getByTestId('plan').locator(`[data-testid="plan-group"][data-group="${name}"]`);
	await expect(group('deleted')).toHaveAttribute('data-count', '2');
	await expect(group('overwrite')).toHaveAttribute('data-count', '6');
	await planRow(page, 'segment').click();
	await expect(page).toHaveURL(/step=segment/);
	await show(page, 'plan');
	await page.getByTestId('plan').getByRole('button', { name: 'Show these nodes in the dataset' }).click();
	await expectLens(page, 'next');
	await expect(page.getByTestId('lens-only')).toBeChecked();
	await expect(page.getByTestId('lens-words')).toHaveAttribute('data-count', '8');
	await expect(page.getByTestId('tree').locator('.node[data-mark="rerun"]')).toHaveCount(6);
	await expect(page.getByTestId('tree').locator('.node[data-mark="deleted"]')).toHaveCount(2);

	// The run of before: its workflow has two changes since, and they open the changes.
	await show(page, 'run');
	const changes = page.getByTestId('run-workflow-changes');
	await expect(changes).toHaveAttribute('data-count', '2');
	await changes.click();
	const view = page.getByTestId('changes-view');
	await expect(page.getByTestId('centre')).toHaveAttribute('data-show', 'changes');
	const threshold = view.locator('[data-testid="change-row"][data-id="segment"][data-what="threshold"]');
	await expect(threshold.locator('.before')).toHaveText('0.5');
	await expect(threshold.locator('.after')).toHaveText('0.3');
	await expect(view.locator('[data-testid="change-row"][data-id="well_table"]')).toHaveAttribute('data-change', 'removed');

	// "Restore" brings the workflow of the run back, and undo takes the restore back.
	await view.getByTestId('restore').click();
	await expect(view).toHaveAttribute('data-count', '0');
	await expect
		.poll(async () => {
			const flow = await stored(request);
			return [flow.steps.length, flow.steps[1].parameters.threshold];
		})
		.toEqual([4, 0.5]);
	await expect(page.getByTestId('run-status')).toHaveAttribute('data-kind', 'nothing');
	await page.getByRole('button', { name: 'undo', exact: true }).click();
	await expect(view).toHaveAttribute('data-count', '2');
	await expect.poll(async () => (await stored(request)).steps.length).toBe(3);

	// A second run, with the workflow as it is now. Every run is in the history, and
	// the arrows go from a run to the one before.
	await page.getByTestId('run-button').click();
	await page.getByTestId('run-confirm').getByRole('button', { name: /Run, and delete 2 nodes/ }).click();
	await expect(runDetail(page).getByRole('heading', { name: 'Run 2' })).toBeVisible();
	await expect(runState(page)).toHaveAttribute('data-state', 'complete');
	await expect(page.getByTestId('run-workflow-same')).toBeVisible();

	// The page reads its run again when the dataset changes, and that answer can
	// come late. The user is on the run before by then, and the page stays there
	// (A23 of docs/bugs.md). Here the answer waits until the user went on.
	const second = (await api.get(`/datasets/${NAME}/runs`))[0].run;
	const ofSecond = (one) => one.url().endsWith(`/api/runs/${second}`);
	let release;
	const waited = new Promise((resolve) => (release = resolve));
	await page.route(`**/api/runs/${second}`, async (route) => {
		await waited;
		await route.continue();
	});
	const asked = page.waitForRequest(ofSecond);
	const late = page.waitForResponse(ofSecond);
	await page.getByRole('button', { name: 'Sync', exact: true }).click();
	await asked;
	await runDetail(page).getByRole('button', { name: 'The run before' }).click();
	await expect(runDetail(page).getByRole('heading', { name: 'Run 1' })).toBeVisible();
	release();
	await late;
	await expect(page.getByRole('button', { name: 'Sync', exact: true })).toBeEnabled();
	await page.unroute(`**/api/runs/${second}`);
	await expect(runDetail(page).getByRole('heading', { name: 'Run 1' })).toBeVisible();
	await expect(page.getByTestId('run-workflow-changes')).toBeVisible();
	await show(page, 'history');
	const rows = page.getByTestId('runs').locator('tbody tr');
	await expect(rows).toHaveCount(2);
	await expect(rows.nth(1)).toHaveClass(/chosen/);
	await rows.first().click();
	await expect(page.getByTestId('centre')).toHaveAttribute('data-show', 'run');
	await expect(runDetail(page).getByRole('heading', { name: 'Run 2' })).toBeVisible();

	// A job of the run shows its log, and the log names its step and its node.
	await jobs(page).locator('tbody tr').first().getByRole('button', { name: 'log' }).click();
	await expect(page.getByTestId('centre')).toHaveAttribute('data-show', 'run');
	await expect(page.getByTestId('log')).toBeVisible();
	await expect(page).toHaveURL(/job=/);
	await page.getByRole('button', { name: 'Close', exact: true }).click();
	await expect(page.getByTestId('centre')).toHaveAttribute('data-show', 'run');
	await expect(page).not.toHaveURL(/job=/);
});
