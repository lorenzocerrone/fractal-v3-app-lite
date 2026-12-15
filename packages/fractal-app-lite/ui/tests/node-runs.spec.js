// All the runs of a node (step W3 of the plan of the centre pane): the node view lists
// the runs of the step that made the node on its primary node, the newest first, from
// the server (S3), with a link to each run; a step that was renamed says so.
import { test, expect } from '@playwright/test';
import { demo, finishRun, openProject } from './helpers.js';

const centre = (page) => page.getByTestId('centre');
const detail = (page) => page.getByTestId('node-detail');
const runRows = (page) => detail(page).getByTestId('node-run-row');
const row = (page, key) => page.locator(`[data-testid="tree-row"][data-key="${key}"]`);

const LABEL = 'plate.zarr/A/1/0/labels/nuclei';

/** The workflow with a new threshold for the step of the segmentation. */
async function threshold(api, name, value, id = 'segment') {
	const workflow = await api.get(`/datasets/${name}/workflow`);
	workflow.steps.find((step) => step.id === id).parameters.threshold = value;
	await api.put(`/datasets/${name}/workflow`, workflow);
	return workflow;
}

test('a node lists its runs, the newest first, and a link opens one in the centre', async ({ page, request }) => {
	const name = 'node-runs';
	const api = await demo(request, name);
	const first = await finishRun(api, name);
	await threshold(api, name, 0.3);
	const second = await finishRun(api, name);

	await openProject(page, name);
	await row(page, `${LABEL}|`).click();
	await expect(centre(page)).toHaveAttribute('data-show', 'node');
	await expect(runRows(page)).toHaveCount(2);
	await expect(runRows(page).nth(0)).toHaveAttribute('data-run', second);
	await expect(runRows(page).nth(0)).toHaveAttribute('data-made', 'true');
	await expect(runRows(page).nth(0)).toHaveAttribute('data-state', 'done');
	await expect(runRows(page).nth(1)).toHaveAttribute('data-run', first);
	await expect(runRows(page).nth(1)).not.toHaveAttribute('data-made', 'true');
	await expect(runRows(page).nth(1)).toHaveAttribute('data-state', 'done');
	await expect(detail(page).getByTestId('node-runs-renamed')).toHaveCount(0);

	// A run that ends while the node shows: the list reads it.
	await threshold(api, name, 0.4);
	const third = await finishRun(api, name);
	await expect(runRows(page)).toHaveCount(3);
	await expect(runRows(page).nth(0)).toHaveAttribute('data-run', third);

	// The link of an older run opens it in the centre.
	await runRows(page).nth(2).getByRole('button').click();
	await expect(centre(page)).toHaveAttribute('data-show', 'run');
	await expect(page).toHaveURL(new RegExp(`run=${first}`));
});

test('a step that was renamed: the node says it, then names its runs under the old id', async ({ page, request }) => {
	const name = 'node-runs-renamed';
	const api = await demo(request, name);
	const first = await finishRun(api, name);

	await openProject(page, name);
	await row(page, `${LABEL}|`).click();
	await expect(runRows(page)).toHaveCount(1);
	await expect(detail(page).getByTestId('node-runs-renamed')).toHaveCount(0);

	// The id of the step changes, and so do the inputs that name it.
	const workflow = await api.get(`/datasets/${name}/workflow`);
	workflow.steps.find((step) => step.id === 'segment').id = 'nuclei';
	const rename = (value) => {
		if (value && typeof value === 'object' && !Array.isArray(value) && value.step === 'segment') value.step = 'nuclei';
		for (const one of Object.values(value || {})) if (one && typeof one === 'object') rename(one);
	};
	for (const step of workflow.steps) rename([step.primary, step.secondary]);
	await api.put(`/datasets/${name}/workflow`, workflow);
	const renamed = detail(page).getByTestId('node-runs-renamed');
	await expect(renamed).toHaveAttribute('data-gone', 'segment');

	// A run of the step under its new id makes the node again: the runs of the old id
	// are named under the list.
	await threshold(api, name, 0.3, 'nuclei');
	await finishRun(api, name);
	await expect(runRows(page)).toHaveCount(1);
	await expect(renamed).not.toHaveAttribute('data-gone');
	await expect(renamed).toHaveAttribute('data-others', '1');
	await expect(renamed.getByTestId('node-runs-before')).toHaveAttribute('data-run', first);
});
