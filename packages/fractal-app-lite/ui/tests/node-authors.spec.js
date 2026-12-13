// A node says that a run of an agent made it (step A5 of the plan of the centre pane):
// the tree has the mark of the agent beside such a node, and the node view says the
// run that made it and who started it. A node of a run of the person has no mark.
import { test, expect } from '@playwright/test';
import { demo, finishRun, openProject } from './helpers.js';

const centre = (page) => page.getByTestId('centre');
const detail = (page) => page.getByTestId('node-detail');
const row = (page, key) => page.locator(`[data-testid="tree-row"][data-key="${key}"]`);

const IMAGE = 'plate.zarr/A/1/0|';
const LABEL = 'plate.zarr/A/1/0/labels/nuclei|';
const ROI = 'plate.zarr/A/1/0/tables/nuclei_ROI_table|';

/** A run that an agent starts, with its name in the header, to its end. */
async function agentRun(request, api, name, agent = 'Claude') {
	const headers = { ...api.headers, 'x-fractal-author': agent };
	const answer = await request.post(`/api/datasets/${name}/runs`, { headers, data: {} });
	expect(answer.ok(), `run: ${answer.status()}`).toBe(true);
	const { run } = await answer.json();
	await expect.poll(async () => (await api.get(`/runs/${run}`)).state).toBe('complete');
	return run;
}

test('the nodes that a run of an agent made have its mark, in the tree and in their view', async ({ page, request }) => {
	const name = 'node-authors';
	const api = await demo(request, name);
	// The person runs the workflow; the agent then runs it again with a new threshold,
	// which makes the label again and leaves the image of the person.
	await finishRun(api, name);
	const workflow = await api.get(`/datasets/${name}/workflow`);
	workflow.steps.find((step) => step.id === 'segment').parameters.threshold = 0.3;
	await api.put(`/datasets/${name}/workflow`, workflow);
	await agentRun(request, api, name);

	await openProject(page, name);
	const mark = row(page, LABEL).getByTestId('tree-agent');
	await expect(mark).toHaveText('Claude');
	await expect(mark).toHaveAttribute('data-kind', 'agent');
	await expect(mark).toHaveAttribute('title', 'Claude, an agent, started the run that made this node');
	// A reader of the screen hears who made the node, not only a name.
	await expect(row(page, LABEL)).toContainText('made by a run of Claude');
	await expect(row(page, IMAGE).getByTestId('tree-agent')).toHaveCount(0);

	// The view of the label: the run that made it, started by the agent.
	await row(page, LABEL).click();
	await expect(centre(page)).toHaveAttribute('data-show', 'node');
	const made = detail(page).getByTestId('node-made');
	await expect(made).toContainText('Run 2 · ');
	// Who started it: a line of its own, under the run.
	await expect(made.getByTestId('node-started-by')).toHaveText('started by Claude');
	await expect(made.getByTestId('node-agent')).toHaveAttribute('data-kind', 'agent');

	// The view of the image: a run of the person, with no mark.
	await row(page, IMAGE).click();
	await expect(detail(page)).toHaveAttribute('data-key', IMAGE);
	await expect(detail(page).getByTestId('node-made')).toContainText('Run 1 · ');
	await expect(detail(page).getByTestId('node-agent')).toHaveCount(0);
});

test('a run of an agent that ends while the page is open: its nodes get the mark', async ({ page, request }) => {
	const name = 'node-authors-live';
	const api = await demo(request, name);
	await finishRun(api, name);
	await openProject(page, name);
	await expect(row(page, LABEL)).toBeVisible();
	await expect(row(page, LABEL).getByTestId('tree-agent')).toHaveCount(0);

	const workflow = await api.get(`/datasets/${name}/workflow`);
	workflow.steps.find((step) => step.id === 'segment').parameters.threshold = 0.3;
	await api.put(`/datasets/${name}/workflow`, workflow);
	await agentRun(request, api, name);
	await expect(row(page, LABEL).getByTestId('tree-agent')).toHaveText('Claude');
	await expect(row(page, IMAGE).getByTestId('tree-agent')).toHaveCount(0);
});

test('a long name of an agent is cut in the tree, and the name of the node stays whole', async ({ page, request }) => {
	const name = 'node-authors-long';
	const agent = `Claude-${'x'.repeat(57)}`; // 64 letters, the most that the server takes
	const api = await demo(request, name);
	await finishRun(api, name);
	const workflow = await api.get(`/datasets/${name}/workflow`);
	workflow.steps.find((step) => step.id === 'segment').parameters.threshold = 0.3;
	await api.put(`/datasets/${name}/workflow`, workflow);
	await agentRun(request, api, name, agent);

	await openProject(page, name);
	const mark = row(page, LABEL).getByTestId('tree-agent');
	await expect(mark).toHaveText(agent);
	await expect(mark).toHaveAttribute('title', `${agent}, an agent, started the run that made this node`);
	const cut = (locator) => locator.evaluate((one) => one.scrollWidth > one.clientWidth);
	// The mark is cut, and the names of the nodes are whole, a long one too.
	await expect.poll(() => cut(mark)).toBe(true);
	for (const key of [LABEL, ROI]) {
		await expect(row(page, key).getByTestId('tree-agent')).toHaveText(agent);
		await expect.poll(() => cut(row(page, key).getByTestId('tree-name'))).toBe(false);
	}

	// The view of the label: the line of the agent stays inside its box.
	await row(page, LABEL).click();
	const line = page.getByTestId('node-started-by');
	await expect(line.getByTestId('node-agent')).toHaveText(agent);
	await expect.poll(() => cut(line)).toBe(false);
});
