// The history and the changes in the centre (boards O, P, T7 and T8): the runs and the
// saved versions in one list, each against the workflow of now; the probes of the
// scans under it; the changes between two workflows, on the graph and in a list; and
// a restore, which the server refuses when an agent wrote the workflow just before.
import { test, expect } from '@playwright/test';
import { demo, finishRun, openProject, openWorkflow, show } from './helpers.js';

const centre = (page) => page.getByTestId('centre');
const rows = (page) => page.getByTestId('history-view').getByTestId('history-row');
const stored = async (api, name) => api.get(`/datasets/${name}/workflow`);
const segment = (workflow) => workflow.steps.find((one) => one.id === 'segment');

/** Two runs and a version between them: run 1 and the version have the workflow of
 * the demo, run 2 a new threshold and no well table, and now a third threshold and a
 * trial step. */
async function story(request, name) {
	const api = await demo(request, name);
	await finishRun(api, name);
	await api.post(`/datasets/${name}/versions`, { name: 'First full pipeline' });
	let workflow = await stored(api, name);
	segment(workflow).parameters.threshold = 0.4;
	workflow.steps = workflow.steps.filter((one) => one.id !== 'well_table');
	await api.put(`/datasets/${name}/workflow`, workflow);
	await finishRun(api, name);
	workflow = await stored(api, name);
	segment(workflow).parameters.threshold = 0.3;
	workflow.steps.push({ ...segment(workflow), id: 'trial', name: 'Trial', parameters: { ...segment(workflow).parameters, label_name: 'trial' } });
	await api.put(`/datasets/${name}/workflow`, workflow);
	const [two, one] = await api.get(`/datasets/${name}/runs`);
	return { api, one: one.run, two: two.run };
}

test('the history: the runs and the versions, against now, by the mouse and the keyboard', async ({ page, request }) => {
	const name = 'history-list';
	const { one, two } = await story(request, name);
	await openProject(page, name);
	await show(page, 'history');

	// One list, the newest first: run 2, the version, run 1. Each says how many changes
	// there are against the workflow of now, once the row is in view.
	await expect(rows(page)).toHaveCount(3);
	await expect(page.getByTestId('history-counts')).toHaveAttribute('data-runs', '2');
	await expect(page.getByTestId('history-counts')).toHaveAttribute('data-versions', '1');
	const kinds = await rows(page).evaluateAll((all) => all.map((row) => row.dataset.kind));
	expect(kinds).toEqual(['run', 'version', 'run']);
	await expect(rows(page).nth(0)).toHaveAttribute('data-id', `run-${two}`);
	await expect(rows(page).nth(0)).toHaveAttribute('data-against', '2');
	await expect(rows(page).nth(1)).toHaveAttribute('data-against', '3');
	await expect(rows(page).nth(2)).toHaveAttribute('data-against', '3');
	await expect(rows(page).nth(0).getByTestId('history-by')).toHaveAttribute('data-kind', 'person');
	await expect(rows(page).nth(0).locator('[data-state]')).toHaveAttribute('data-state', 'complete');
	// The name of a version is in view, cut in its cell when it is long, never dropped.
	const button = rows(page).nth(1).getByTestId('history-open');
	const cell = rows(page).nth(1).locator('td').first();
	const [inner, outer] = [await button.boundingBox(), await cell.boundingBox()];
	expect(inner.width).toBeGreaterThan(20);
	expect(inner.x + inner.width).toBeLessThanOrEqual(outer.x + outer.width + 0.5);

	// The filter: the runs only, the versions only.
	const filter = page.getByTestId('history-filter');
	await filter.locator('[data-value="versions"]').click();
	await expect(rows(page)).toHaveCount(1);
	await expect(rows(page)).toHaveAttribute('data-kind', 'version');
	await filter.locator('[data-value="runs"]').click();
	await expect(rows(page)).toHaveCount(2);
	await filter.locator('[data-value="all"]').click();
	await expect(rows(page)).toHaveCount(3);

	// "Against now" opens the changes between the row and now.
	await page.waitForTimeout(500);
	await rows(page).nth(2).getByTestId('history-against').click();
	await expect(centre(page)).toHaveAttribute('data-show', 'changes');
	await expect(page.getByTestId('changes-view')).toHaveAttribute('data-from', `run-${one}`);
	await expect(page.getByTestId('changes-view')).toHaveAttribute('data-to', 'now');
	await page.goBack();
	await expect(centre(page)).toHaveAttribute('data-show', 'history');

	// The keyboard reaches the name of a row, a button: Enter on a run opens the run,
	// Space on a version its changes.
	await page.waitForTimeout(500);
	await rows(page).nth(0).getByTestId('history-open').focus();
	await page.keyboard.press('Enter');
	await expect(centre(page)).toHaveAttribute('data-show', 'run');
	await expect(page.getByTestId('run-view')).toHaveAttribute('data-run', two);
	await page.goBack();
	await expect(centre(page)).toHaveAttribute('data-show', 'history');
	await page.waitForTimeout(500);
	await rows(page).nth(1).getByTestId('history-open').focus();
	await page.keyboard.press(' ');
	await expect(centre(page)).toHaveAttribute('data-show', 'changes');
	await expect(page.getByTestId('changes-view')).toHaveAttribute('data-from', /^v/);
	await page.goBack();

	// A click on a row of a run opens the run.
	await page.waitForTimeout(500);
	await rows(page).nth(2).locator('td').first().click();
	await expect(page.getByTestId('run-view')).toHaveAttribute('data-run', one);
});

test('the probes of the scans are a table of their own under the list', async ({ page, request }) => {
	const name = 'history-probes';
	await demo(request, name);
	await openProject(page, name);
	await show(page, 'history');
	const probe = page.getByTestId('probes').getByTestId('probe-row');
	await expect(probe).toHaveCount(1);
	await expect(probe).toHaveAttribute('data-state', 'done');
	await expect(probe.locator('[data-count="new"]')).toHaveText(/^\d+$/);
	// The keyboard opens the scan in the editor.
	await probe.getByTestId('probe-open').focus();
	await page.keyboard.press('Enter');
	await expect(centre(page)).toHaveAttribute('data-show', 'step');
	await expect(page.getByTestId('scan-editor')).toBeVisible();
});

test('the changes: the marks on the graph, a removed step beside it, the list, and the cost of a restore', async ({ page, request }) => {
	const name = 'changes-view';
	const { one, two } = await story(request, name);
	await page.goto(`/projects/${name}?show=changes&with=run-${one}..now`);
	const view = page.getByTestId('changes-view');
	await expect(centre(page)).toHaveAttribute('data-show', 'changes');
	await expect(view).toHaveAttribute('data-count', '3');

	// The graph of now: the segmentation changed (one part, the threshold), the trial
	// is added, the others are the same. The well table of run 1 is listed beside it.
	const node = (id) => view.locator(`[data-testid="dag-node"][data-step="${id}"]`);
	await expect(node('segment')).toHaveAttribute('data-mark', 'changed');
	await expect(node('segment').getByTestId('dag-mark')).toHaveAttribute('data-count', '1');
	await expect(node('trial')).toHaveAttribute('data-mark', 'added');
	await expect(node('convert')).toHaveAttribute('data-mark', 'same');
	await expect(node('well_table')).toHaveCount(0);
	await expect(view.getByTestId('changes-removed').locator('[data-id="well_table"]')).toBeVisible();
	await expect(view.getByTestId('dag-legend').locator('[data-key="removed"]')).toHaveAttribute('data-count', '1');

	// The list: one row for each part, and one for a step added or removed.
	const row = (id, what) => view.locator(`[data-testid="change-row"][data-id="${id}"][data-what="${what}"]`);
	await expect(row('segment', 'threshold').locator('.before')).toHaveText('0.5');
	await expect(row('segment', 'threshold').locator('.after')).toHaveText('0.3');
	await expect(row('well_table', 'step')).toHaveAttribute('data-change', 'removed');
	await expect(row('trial', 'step')).toHaveAttribute('data-change', 'added');

	// One side is now: the restore is offered, with what the next run does then.
	const restore = view.getByTestId('changes-restore');
	await expect(restore).toHaveAttribute('data-side', `run-${one}`);
	await expect(restore.getByTestId('restore-cost')).toHaveAttribute('data-jobs', /^[1-9]\d*$/);
	await restore.getByTestId('restore-plan-toggle').click();
	await expect(restore.getByTestId('restore-plan').locator('tbody tr')).not.toHaveCount(0);

	// Two runs: no side is now, and no restore.
	await view.getByTestId('changes-to').selectOption(`run-${two}`);
	await expect(view).toHaveAttribute('data-to', `run-${two}`);
	await expect(view).toHaveAttribute('data-count', '2');
	await expect(view.getByTestId('changes-restore')).toHaveCount(0);
});

test('"Since run N" of the workflow opens the changes from that run to now', async ({ page, request }) => {
	const name = 'changes-since';
	const { two } = await story(request, name);
	await openProject(page, name);
	const view = await openWorkflow(page);
	await expect(view.getByTestId('fact-since')).toHaveAttribute('data-count', '2');
	await view.getByTestId('fact-since').click();
	await expect(centre(page)).toHaveAttribute('data-show', 'changes');
	await expect(page.getByTestId('changes-view')).toHaveAttribute('data-from', `run-${two}`);
	await expect(page.getByTestId('changes-view')).toHaveAttribute('data-count', '2');
	// Nothing removed since run 2: the legend has no key for it.
	await expect(page.getByTestId('dag-legend').locator('[data-key="removed"]')).toHaveCount(0);
});

test('a restore over a write that an agent just made says so, and changes nothing', async ({ page, request }) => {
	const name = 'changes-refused';
	const api = await demo(request, name);
	const run = await finishRun(api, name);
	const workflow = await stored(api, name);
	segment(workflow).parameters.threshold = 0.3;
	await api.put(`/datasets/${name}/workflow`, workflow);
	await page.goto(`/projects/${name}?show=changes&with=run-${run}..now`);
	const view = page.getByTestId('changes-view');
	await expect(view).toHaveAttribute('data-count', '1');
	await expect(view.getByTestId('restore-cost')).toBeVisible();

	// The write of the restore leaves the page; the agent writes first.
	const agent = { ...api.headers, 'x-fractal-author': 'Claude' };
	await page.route(`**/api/datasets/${name}/workflow`, async (route) => {
		if (route.request().method() !== 'PUT') return route.continue();
		const answer = await request.get(`/api/datasets/${name}/workflow`);
		const theirs = await answer.json();
		segment(theirs).parameters.threshold = 0.9;
		const wrote = await request.put(`/api/datasets/${name}/workflow`, { headers: { ...agent, 'if-match': answer.headers().etag }, data: theirs });
		expect(wrote.ok()).toBe(true);
		await route.continue();
	});
	await view.getByTestId('restore').click();

	// The server refused it: the page says so, and holds the workflow of the agent.
	await expect(view.getByTestId('restore-refused')).toBeVisible();
	await expect.poll(async () => segment(await stored(api, name)).parameters.threshold).toBe(0.9);
	await expect(view.locator('[data-testid="change-row"][data-what="threshold"] .after')).toHaveText('0.9');
	await expect(page.getByTestId('theirs')).toHaveCount(0);
	await page.unroute(`**/api/datasets/${name}/workflow`);
	// Nothing of the restore was saved after it.
	await page.waitForTimeout(1000);
	expect(segment(await stored(api, name)).parameters.threshold).toBe(0.9);
});
