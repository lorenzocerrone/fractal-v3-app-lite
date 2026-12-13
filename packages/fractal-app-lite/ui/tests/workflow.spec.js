// The workflow in the centre: the title of the outline and the count on the Run
// button open it; it holds the strip of facts, the graph and the plan of the next
// run, with the time of the jobs from the last run, and it says when a run goes on.
import { test, expect } from '@playwright/test';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { demo, finishRun, openProject, openStep, openWorkflow, outlineRow, runButton } from './helpers.js';

const home = process.env.FRACTAL_LITE_UI_HOME;
const slow = (on) => (on ? writeFileSync(join(home, 'slow'), '') : rmSync(join(home, 'slow'), { force: true }));

test.afterEach(() => slow(false));

const centre = (page) => page.getByTestId('centre');
const planRowIn = (view, step) => view.getByTestId('plan').locator(`tbody tr:has([data-testid="plan-step"]:text-is("${step}"))`);

test('the title of the outline and the count on the Run button show the workflow, its graph and its plan', async ({
	page,
	request
}) => {
	const name = 'workflow-view';
	await demo(request, name);
	await openProject(page, name);
	await expect(centre(page)).toHaveAttribute('data-show', 'step');

	// The title, with the mouse: the workflow takes the centre, and the title the
	// dark border of what is in it; no step has it.
	const title = page.getByTestId('outline-workflow');
	const view = await openWorkflow(page);
	await expect(page).toHaveURL(/show=workflow/);
	await expect(title).toHaveClass(/in-centre/);
	await expect(title).toHaveAttribute('aria-current', 'true');
	await expect(page.locator('[data-testid="outline-row"][aria-current="true"]')).toHaveCount(0);
	await expect(page.getByTestId('workflow-bar')).toBeVisible();

	// The strip of facts, the graph and the plan, in the view.
	const next = view.getByTestId('fact-next');
	const jobs = await runButton(page).getAttribute('data-jobs');
	await expect(next).toHaveAttribute('data-jobs', jobs);
	await expect(view.getByTestId('fact-exist')).toHaveAttribute('data-count', '0');
	await expect(view.locator('[data-fact="last"]')).toBeVisible();
	await expect(view.getByTestId('dag-node')).toHaveCount(5);
	await expect(view.getByTestId('dag-legend')).toBeVisible();
	await expect(planRowIn(view, 'convert')).toHaveCount(1);
	// No run yet: no time, on the button, in the strip or in the column "Time".
	await expect(next).not.toHaveAttribute('data-seconds', /./);
	await expect(page.getByTestId('run-count')).not.toHaveAttribute('data-seconds', /./);
	await expect(planRowIn(view, 'convert').getByTestId('plan-time')).toHaveText('');

	// A row of the outline puts its step in the centre; the title, with the keyboard,
	// the workflow again.
	await outlineRow(page, 'Convert').click();
	await expect(centre(page)).toHaveAttribute('data-show', 'step');
	await expect(title).not.toHaveClass(/in-centre/);
	await title.focus();
	await page.keyboard.press('Enter');
	await expect(centre(page)).toHaveAttribute('data-show', 'workflow');

	// A row of the plan puts its step in the editor; with the keyboard, its name.
	await planRowIn(view, 'measure').click();
	await expect(centre(page)).toHaveAttribute('data-show', 'step');
	await expect(page).toHaveURL(/\?step=measure$/);
	await openWorkflow(page);
	await planRowIn(view, 'convert').getByTestId('plan-step').focus();
	await page.keyboard.press('Tab');
	await expect(planRowIn(view, 'segment').getByTestId('plan-step')).toBeFocused();
	await page.keyboard.press('Enter');
	await expect(centre(page)).toHaveAttribute('data-show', 'step');
	await expect(page).toHaveURL(/\?step=segment$/);

	// The count on the Run button shows the workflow; the button itself still runs.
	await openStep(page, 'Convert');
	await page.getByTestId('run-count').click();
	await expect(centre(page)).toHaveAttribute('data-show', 'workflow');
	await expect(page.getByTestId('run-count')).toHaveAttribute('data-jobs', jobs);
});

test('after a run, a count of jobs has its time, from the times of the jobs of that run', async ({ page, request }) => {
	const name = 'workflow-times';
	const api = await demo(request, name);
	await finishRun(api, name);
	// A new threshold: segment and what follows it run again; convert does not.
	const workflow = await api.get(`/datasets/${name}/workflow`);
	workflow.steps.find((step) => step.id === 'segment').parameters.threshold = 0.4;
	await api.put(`/datasets/${name}/workflow`, workflow);
	await openProject(page, name);
	const view = await openWorkflow(page);

	const seconds = /^\d+$/;
	await expect(page.getByTestId('run-count')).toHaveAttribute('data-seconds', seconds);
	await expect(view.getByTestId('fact-next')).toHaveAttribute('data-seconds', seconds);
	await expect(planRowIn(view, 'segment').getByTestId('plan-time')).toHaveAttribute('data-seconds', seconds);
	await expect(planRowIn(view, 'segment').getByTestId('plan-time')).not.toHaveText('');
	// A step with no job in the next run has no time.
	await expect(planRowIn(view, 'convert').getByTestId('plan-time')).not.toHaveAttribute('data-seconds', /./);
	// The last run, and the one change since it.
	await expect(view.getByTestId('fact-last')).toBeVisible();
	await expect(view.getByTestId('fact-since')).toHaveAttribute('data-count', '1');
	await expect(view.getByTestId('fact-exist')).toHaveAttribute('data-count', /^[1-9]\d*$/);
	// While a run goes on, the last run is still the one that ended, as for "since".
	slow(true);
	const { run } = await api.post(`/datasets/${name}/runs`);
	await expect(view.getByTestId('plan-during-run')).toBeVisible();
	await expect(view.getByTestId('fact-last')).not.toHaveAttribute('data-run', run);
	await expect(view.getByTestId('fact-since')).toHaveAttribute('data-count', '1');
	slow(false);
	await expect(view.getByTestId('plan-during-run')).toHaveCount(0, { timeout: 120_000 });
});

test('a plan shown while a run goes on says so', async ({ page, request }) => {
	const name = 'workflow-during';
	const api = await demo(request, name);
	await openProject(page, name);
	const view = await openWorkflow(page);
	await expect(view.getByTestId('plan-during-run')).toHaveCount(0);
	slow(true);
	const { number } = await api.post(`/datasets/${name}/runs`);
	const label = view.getByTestId('plan-during-run');
	await expect(label).toBeVisible();
	await expect(label).toHaveAttribute('data-run', String(number));
	// A run that another started leaves the centre as it is.
	await expect(centre(page)).toHaveAttribute('data-show', 'workflow');
	slow(false);
	await expect(label).toHaveCount(0, { timeout: 120_000 });
});
