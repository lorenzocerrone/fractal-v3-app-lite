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

/** A run that an agent starts, with its name in the header, to its end. */
async function agentRun(request, api, name) {
	const headers = { ...api.headers, 'x-fractal-author': 'Claude' };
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
	await expect(row(page, IMAGE).getByTestId('tree-agent')).toHaveCount(0);

	// The view of the label: the run that made it, started by the agent.
	await row(page, LABEL).click();
	await expect(centre(page)).toHaveAttribute('data-show', 'node');
	const made = detail(page).getByTestId('node-made');
	await expect(made).toContainText('Run 2 · ');
	await expect(made).toContainText('started by Claude');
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
