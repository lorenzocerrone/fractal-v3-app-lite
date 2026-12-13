// The reasons of the next run in the page (step W1 of the plan of the centre pane):
// the column "Why" of the plan says why each step has jobs, and a node says the
// parameters that made it against the ones of the workflow now (boards F, H, T1, T5).
// The server compares the jobs; the page says what it answers.
import { test, expect } from '@playwright/test';
import { demo, finishRun, openProject, openWorkflow } from './helpers.js';

const why = (view, step) =>
	view.getByTestId('plan').locator(`tbody tr:has([data-testid="plan-step"]:text-is("${step}"))`).getByTestId('plan-why');
const parts = (cell) => cell.getByTestId('plan-why-part');
const detail = (page) => page.getByTestId('node-detail');
const parameter = (page, name) => detail(page).locator(`[data-testid="node-parameter"][data-name="${name}"]`);
const LABEL = 'plate.zarr/A/1/0/labels/nuclei';
const showNode = (page, name, path) => page.goto(`/projects/${name}?show=node&node=${encodeURIComponent(`${path}|`)}`);

async function newThreshold(api, name, threshold) {
	const workflow = await api.get(`/datasets/${name}/workflow`);
	workflow.steps.find((one) => one.id === 'segment').parameters.threshold = threshold;
	await api.put(`/datasets/${name}/workflow`, workflow);
}

test('the column "Why" says why each step has jobs: new, a parameter that changed, an input made again', async ({
	page,
	request
}) => {
	const name = 'reasons-why';
	const api = await demo(request, name);
	await openProject(page, name);

	// Before the first run, every job is new.
	let view = await openWorkflow(page);
	await expect(parts(why(view, 'segment'))).toHaveCount(1);
	await expect(parts(why(view, 'segment'))).toHaveAttribute('data-kind', 'new');

	// After a run and a new threshold: the threshold of segment, and the steps after it
	// by the step that makes their input again. A step with no job says nothing.
	await finishRun(api, name);
	await newThreshold(api, name, 0.3);
	await page.reload();
	view = await openWorkflow(page);
	const segment = parts(why(view, 'segment'));
	await expect(segment).toHaveCount(1);
	await expect(segment).toHaveAttribute('data-kind', 'parameter');
	await expect(segment).toHaveAttribute('data-name', 'threshold');
	await expect(parts(why(view, 'measure'))).toHaveAttribute('data-kind', 'input');
	await expect(parts(why(view, 'measure'))).toHaveAttribute('data-name', 'label');
	await expect(parts(why(view, 'well_table'))).toHaveAttribute('data-kind', 'input');
	await expect(parts(why(view, 'convert'))).toHaveCount(0);
});

test('a node says the parameters that made it, and the ones of the workflow now', async ({ page, request }) => {
	const name = 'reasons-node';
	const api = await demo(request, name);
	await finishRun(api, name);
	await openProject(page, name);

	// A node that the next run keeps: made with the parameters of now.
	await showNode(page, name, LABEL);
	await expect(detail(page).getByTestId('node-parameters')).toHaveAttribute('data-now', 'true');
	await expect(parameter(page, 'threshold')).toHaveAttribute('data-changed', 'false');
	await expect(parameter(page, 'label_name')).toHaveAttribute('data-changed', 'false');

	// A new threshold: the node is made again, and its row of the threshold says so.
	await newThreshold(api, name, 0.3);
	await page.reload();
	await expect(detail(page).getByTestId('node-mark')).toHaveAttribute('data-state', 'rerun');
	await expect(parameter(page, 'threshold')).toHaveAttribute('data-changed', 'true');
	await expect(parameter(page, 'label_name')).toHaveAttribute('data-changed', 'false');
	await expect(detail(page).getByTestId('node-task')).toHaveCount(0);
});

test('past the reasons of the preview, a node asks for its own, one time; a step shows all its reasons on a click', async ({
	page,
	request
}) => {
	const name = 'reasons-past';
	const api = await demo(request, name);
	await finishRun(api, name);
	await newThreshold(api, name, 0.3);

	// The server as it answers past its limit: no reason in the preview, some left
	// out; and three reasons for segment, of which the column shows two.
	const asked = [];
	await page.route('**/api/datasets/*/preview', async (route) => {
		const response = await route.fetch();
		const answer = await response.json();
		const body = route.request().postDataJSON() || {};
		if (body.reasons_of) {
			asked.push(body.reasons_of);
		} else if (answer.reasons) {
			answer.reasons = [];
			answer.reasons_more = 5;
			const segment = answer.step_reasons.find((one) => one.step === 'segment');
			for (const extra of ['a', 'b']) segment.parameters.push({ name: extra, before: 1, now: 2, jobs: segment.changed });
		}
		await route.fulfill({ response, json: answer });
	});
	await openProject(page, name);

	await showNode(page, name, LABEL);
	await expect(parameter(page, 'threshold')).toHaveAttribute('data-changed', 'true');
	await expect(parameter(page, 'label_name')).toHaveAttribute('data-changed', 'false');
	expect(asked).toEqual([{ path: LABEL, id: null }]);
	// Another read of the preview, with the same workflow: no new request.
	await page.getByTestId('outline-workflow').click();
	await page.goBack();
	await expect(parameter(page, 'threshold')).toHaveAttribute('data-changed', 'true');
	expect(asked).toHaveLength(1);

	// The button shows the reasons past two, in the cell, and does not leave the view.
	const view = await openWorkflow(page);
	const more = why(view, 'segment').getByTestId('plan-why-more');
	await expect(more).toHaveAttribute('aria-expanded', 'false');
	await expect(parts(why(view, 'segment'))).toHaveCount(2);
	await more.click();
	await expect(more).toHaveAttribute('aria-expanded', 'true');
	await expect(parts(why(view, 'segment'))).toHaveCount(3);
	await expect(page.getByTestId('centre')).toHaveAttribute('data-show', 'workflow');
});
