// A run in the centre: the Run button opens it, with the strip of its counts, the
// graph with its progress, its jobs and the log of a job; the cards of the outline
// say done of total while it goes on; the status line at the bottom says the run and
// opens it, and the history; Back of the browser goes back.
import { test, expect } from '@playwright/test';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { demo, finishRun, openProject, openStep, outlineRow, runButton, runState } from './helpers.js';

const home = process.env.FRACTAL_LITE_UI_HOME;
const slow = (on) => (on ? writeFileSync(join(home, 'slow'), '') : rmSync(join(home, 'slow'), { force: true }));

test.afterEach(() => slow(false));

const centre = (page) => page.getByTestId('centre');

test('Run shows the run in the centre, and the cards and the status line follow it', async ({ page, request }) => {
	const name = 'run-view';
	await demo(request, name, { columns: 2 });
	await openProject(page, name);
	await expect(centre(page)).toHaveAttribute('data-show', 'step');
	const status = page.getByTestId('run-status');
	await expect(status.getByTestId('status-run')).toHaveCount(0);

	// The person starts a run: it takes the centre, and the focus does not go to it.
	slow(true);
	await runButton(page).click();
	await expect(centre(page)).toHaveAttribute('data-show', 'run');
	await expect(page).toHaveURL(/show=run/);
	await expect(runState(page)).toHaveAttribute('data-state', 'active');
	expect(await page.evaluate(() => Boolean(document.activeElement?.closest('[data-testid="centre"]')))).toBe(false);

	// The view: the strip of the counts, the graph with done of total on a card that
	// runs, the jobs and the log.
	const view = page.getByTestId('run-view');
	await expect(view.getByTestId('run-total')).toHaveAttribute('data-count', /^[1-9]\d*$/);
	await expect(view.getByTestId('run-facts').locator('[data-fact="done"]')).toBeVisible();
	const card = view.getByTestId('run-graph').locator('[data-testid="dag-node"][data-state="running"]').first();
	await expect(card.getByTestId('dag-progress')).toBeVisible();
	await expect(view.getByTestId('jobs')).toBeVisible();
	await expect(view.getByTestId('log-panel')).toBeVisible();

	// The cards of the outline say done of total, from what the graph has.
	const progress = page.getByTestId('outline').getByTestId('outline-progress').first();
	await expect(progress).toHaveAttribute('data-total', /^[1-9]\d*$/);
	await expect(page.getByTestId('outline-foot-running')).toBeVisible();

	// The status line: the run, its state and done of total, selected while the
	// centre shows it.
	const line = status.getByTestId('status-run');
	await expect(line).toHaveAttribute('data-state', 'active');
	await expect(line).toHaveAttribute('data-total', /^[1-9]\d*$/);
	await expect(line).toHaveAttribute('aria-current', 'true');

	// A step in the centre: the run stays in the status line, not selected, and the
	// line brings it back. The end of the run moves nothing.
	await openStep(page, 'Segment nuclei');
	await expect(line).not.toHaveAttribute('aria-current', 'true');
	slow(false);
	await expect(line).toHaveAttribute('data-state', 'complete', { timeout: 120_000 });
	await expect(centre(page)).toHaveAttribute('data-show', 'step');
	await expect(page.getByTestId('outline-progress')).toHaveCount(0);
	await line.click();
	await expect(centre(page)).toHaveAttribute('data-show', 'run');
	await expect(line).toHaveAttribute('aria-current', 'true');
	await expect(line).toHaveAttribute('data-done', await line.getAttribute('data-total'));

	// Back of the browser: the step again, and Forward the run.
	await page.goBack();
	await expect(centre(page)).toHaveAttribute('data-show', 'step');
	await expect(outlineRow(page, 'Segment nuclei')).toHaveAttribute('aria-current', 'true');
	await page.goForward();
	await expect(centre(page)).toHaveAttribute('data-show', 'run');
});

test('the history in the centre, from the status line, and a run of it', async ({ page, request }) => {
	const name = 'run-history';
	const api = await demo(request, name);
	await finishRun(api, name);
	await finishRun(api, name);
	await openProject(page, name);

	// The status line offers the history: it takes the centre, with every run.
	const history = page.getByTestId('status-history');
	await history.click();
	await expect(centre(page)).toHaveAttribute('data-show', 'history');
	await expect(history).toHaveAttribute('aria-current', 'true');
	const rows = page.getByTestId('history-view').getByTestId('runs').locator('tbody tr');
	await expect(rows).toHaveCount(2);

	// A run of the history goes to the centre; Back returns to the history. (A change
	// soon after another takes its place in the history of the browser: the test waits
	// as a person does.)
	await page.waitForTimeout(500);
	await rows.nth(1).click();
	await expect(centre(page)).toHaveAttribute('data-show', 'run');
	await expect(page.getByTestId('run-detail').getByRole('heading', { name: 'Run 1' })).toBeVisible();
	await page.goBack();
	await expect(centre(page)).toHaveAttribute('data-show', 'history');

	// The Workflow button of a run shows the workflow with its plan.
	await rows.first().click();
	await page.getByTestId('run-workflow-view').click();
	await expect(centre(page)).toHaveAttribute('data-show', 'workflow');
});

test('a run that another starts does not take the centre from the run of the person', async ({ page, request }) => {
	const name = 'run-other';
	const api = await demo(request, name);
	await openProject(page, name);

	// The person's run, to its end: the centre shows it by its id, and its graph says
	// what it did, not what the next run does.
	await runButton(page).click();
	await expect(centre(page)).toHaveAttribute('data-show', 'run');
	await expect(page).toHaveURL(/show=run&run=[0-9a-f-]+/);
	await expect(runState(page)).toHaveAttribute('data-state', 'complete');
	const heading = page.getByTestId('run-detail').getByRole('heading', { name: 'Run 1' });
	await expect(heading).toBeVisible();
	const graph = page.getByTestId('run-graph');
	await expect(graph.locator('[data-testid="dag-node"].next')).toHaveCount(0);
	await expect(graph.getByTestId('dag-progress').first()).toBeVisible();
	await expect(graph.getByTestId('dag-legend').locator('[data-key="next"], [data-key="running"]')).toHaveCount(0);

	// Another starts a run through the API: the status line says it, the centre stays.
	await api.post(`/datasets/${name}/runs`, {});
	await expect(page.getByTestId('status-run')).toContainText('Run 2');
	await expect(heading).toBeVisible();
	await page.reload();
	await expect(centre(page)).toHaveAttribute('data-show', 'run');
	await expect(heading).toBeVisible();
});
