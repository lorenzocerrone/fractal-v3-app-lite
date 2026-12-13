// A run in the centre: the Run button opens it, with the strip of its counts, the
// graph with its progress, its jobs and the log of a job; the cards of the outline
// say done of total while it goes on; the status line at the bottom says the run and
// opens it, and the history; Back of the browser goes back. A run of an agent says so
// in the status line and does not take the centre; the failed jobs are in groups.
import { test, expect } from '@playwright/test';
import { readdirSync, rmSync, writeFileSync } from 'node:fs';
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

test('a run of an agent says so in the status line, and the keyboard reaches it', async ({ page, request }) => {
	const name = 'run-agent';
	const api = await demo(request, name);
	await openProject(page, name);
	await expect(centre(page)).toHaveAttribute('data-show', 'step');
	const status = page.getByTestId('run-status');
	await expect(status.getByTestId('status-other')).toHaveCount(0);

	// The agent starts a run: the line says who started it and offers the run by its
	// name; the centre and the focus stay; the status region says it.
	slow(true);
	const agent = { ...api.headers, 'x-fractal-author': 'Claude' };
	const answer = await request.post(`/api/datasets/${name}/runs`, { headers: agent, data: {} });
	expect(answer.ok()).toBe(true);
	const { run } = await answer.json();
	const line = status.getByTestId('status-run');
	await expect(line).toHaveAttribute('data-state', 'active');
	await expect(line.getByTestId('status-author')).toHaveText('Claude');
	const other = status.getByTestId('status-other');
	await expect(other).toHaveAttribute('data-run', run);
	await expect(other).toHaveText('Run 1');
	await expect(status.getByRole('status')).toHaveText('Claude started run 1');
	await expect(centre(page)).toHaveAttribute('data-show', 'step');
	expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);

	// The keyboard opens it: the run takes the centre, and the link goes. The focus
	// goes to the run of the line, which shows the same run.
	await other.focus();
	await page.keyboard.press('Enter');
	await expect(centre(page)).toHaveAttribute('data-show', 'run');
	await expect(page.getByTestId('run-view')).toHaveAttribute('data-run', run);
	await expect(line).toHaveAttribute('aria-current', 'true');
	await expect(other).toHaveCount(0);
	await expect(line).toBeFocused();
	slow(false);
});

test('a run that the person starts is said in the status region', async ({ page, request }) => {
	const name = 'run-said';
	await demo(request, name);
	await openProject(page, name);
	await runButton(page).click();
	await expect(page.getByTestId('run-status').getByRole('status')).toHaveText('Run 1 started');
	await expect(page.getByTestId('status-author')).toHaveCount(0);
});

test('with "Failed only", the failed jobs are in groups by their message', async ({ page, request }) => {
	const name = 'run-groups';
	const api = await demo(request, name, { fields: 2 });
	// The raw files of the two fields go: their jobs of convert fail.
	const raw = (await api.get(`/datasets/${name}/workflow`)).scans[0].parameters.raw_path;
	for (const file of readdirSync(raw).filter((one) => one.endsWith('.npy'))) rmSync(join(raw, file));
	const { run } = await api.post(`/datasets/${name}/runs`);
	await expect.poll(async () => (await api.get(`/runs/${run}`)).state, { timeout: 120_000 }).not.toBe('active');
	await openProject(page, name);
	await page.getByTestId('status-run').click();
	const jobs = page.getByTestId('jobs');
	const failed = Number(await jobs.locator('.jobs-head [data-state="failed"]').getAttribute('data-count'));
	expect(failed).toBeGreaterThan(0);
	await expect(jobs.getByTestId('failed-group')).toHaveCount(0);

	await jobs.getByRole('checkbox', { name: 'Failed only' }).check();
	const groups = jobs.getByTestId('failed-group');
	await expect(groups.first()).toBeVisible();
	// Each group: a row with its message and its count, above its failed jobs; all
	// the failed jobs are in a group.
	const counts = await groups.evaluateAll((all) =>
		all.map((group) => [Number(group.dataset.count), group.querySelectorAll('[data-state="failed"]').length, group.querySelector('.group') !== null])
	);
	for (const [count, rows, head] of counts) expect([rows, head]).toEqual([count, true]);
	expect(counts.reduce((sum, [count]) => sum + count, 0)).toBe(failed);
	await expect(jobs.locator('[data-state]:not([data-state="failed"])')).toHaveCount(0);
});
