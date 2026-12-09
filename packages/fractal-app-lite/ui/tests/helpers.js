// What the UI tests share: requests to the server, and the ways to reach a part of
// the page. A test says what it wants (the project, the runs, a step), and this file
// knows where the page has it.
import { expect } from '@playwright/test';

/** Requests to the API with the token of the server. */
export async function server(request) {
	const { token } = await (await request.get('/api/session')).json();
	const headers = { 'x-fractal-token': token };
	return {
		headers,
		get: async (path) => (await request.get(`/api${path}`)).json(),
		post: async (path, data) => {
			const answer = await request.post(`/api${path}`, { headers, data });
			expect(answer.ok(), `POST ${path}: ${answer.status()}`).toBe(true);
			return answer.json();
		}
	};
}

/** A demo dataset with a name, and its scan. */
export async function demo(request, name, shape = {}, scan = true) {
	const api = await server(request);
	await api.post('/demo', { name, rows: 'A', columns: 1, fields: 1, ...shape });
	if (scan) await api.post(`/datasets/${name}/scan`, { scans: ['convert_init'] });
	return api;
}

/** One run of a dataset, to its end. */
export async function finishRun(api, name) {
	const { run } = await api.post(`/datasets/${name}/runs`);
	await expect.poll(async () => (await api.get(`/runs/${run}`)).state).toBe('complete');
	return run;
}

/**
 * A new project through the dialog. `parent` is a folder that exists; the dataset
 * goes in a new folder inside it with the name `folder`, or in `parent` itself with
 * no `folder`. `fill` can change the dialog before "Create".
 */
export async function newProject(page, { title, parent, folder = null, fill = null }) {
	await page.getByRole('button', { name: '+ New project' }).click();
	const dialog = page.getByTestId('new-project');
	await dialog.getByTestId('project-title-input').fill(title);
	const path = dialog.getByLabel('the path of the folder');
	await path.fill(parent);
	await path.press('Enter');
	await expect(dialog.getByTestId('folder-picker').locator('.crumbs')).toContainText(parent.split('/').at(-1));
	if (folder === null) await dialog.getByLabel('this folder itself').check();
	else {
		await dialog.getByLabel('a new folder here, with the name').check();
		await dialog.getByLabel('the name of the new folder').fill(folder);
	}
	if (fill) await fill(dialog);
	await expect(dialog.getByRole('button', { name: 'Create', exact: true })).toBeEnabled();
	await dialog.getByRole('button', { name: 'Create', exact: true }).click();
	await expect(dialog).toHaveCount(0);
}

/**
 * What a canvas of the viewer holds: its size, the plane that it drew, the least
 * and the most of its red, whether each pixel is grey, and how many pixels are
 * drawn (not clear).
 */
export const pixels = (canvas) =>
	canvas.evaluate((one) => {
		const data = one.getContext('2d').getImageData(0, 0, one.width, one.height).data;
		const found = { width: one.width, height: one.height, drawn: one.dataset.drawn ?? null, least: 255, most: 0, grey: true, filled: 0 };
		for (let at = 0; at < data.length; at += 4) {
			found.least = Math.min(found.least, data[at]);
			found.most = Math.max(found.most, data[at]);
			if (data[at] !== data[at + 1] || data[at] !== data[at + 2]) found.grey = false;
			if (data[at + 3] > 0) found.filled++;
		}
		return found;
	});

/** The address of a project. */
export const projectPath = (name) => `/projects/${encodeURIComponent(name)}`;

export async function openProject(page, name) {
	await page.goto(projectPath(name));
	await expect(page.getByTestId('project-name')).toHaveText(name);
}

// The workspace of a project holds the workflow, the dataset and the runs in one
// page. The runs are in a drawer that folds.
async function drawer(page, open) {
	const now = (await page.getByTestId('drawer').getAttribute('data-open')) === 'true';
	if (now !== open) await page.getByTestId('drawer-toggle').click();
	await expect(page.getByTestId('drawer')).toHaveAttribute('data-open', String(open));
}

/** A tab of the runs: 'plan', 'run', 'log' or 'history'. The drawer opens on it. */
export async function drawerTab(page, name) {
	await page.getByTestId(`tab-${name}`).click();
	await expect(page.getByTestId('drawer')).toHaveAttribute('data-open', 'true');
	await expect(page.getByTestId('drawer')).toHaveAttribute('data-tab', name);
}

export const showWorkflow = (page) => drawer(page, false);
export const showDataset = (page) => expect(page.getByTestId('dataset')).toBeVisible();
export const showRuns = (page) => drawer(page, true);
export const showTasks = (page) => page.goto('/tasks');

/** No field holds the keyboard: the next key is for the page, as after a click beside the fields. */
export const dropFocus = (page) => page.evaluate(() => document.activeElement?.blur());

/** The button that starts a run, and that stops the run that is active. */
export const runButton = (page) => page.getByTestId('run-button');

/** The row of a step or of a scan in the outline of the workflow, by its name. */
export const outlineRow = (page, name) =>
	page.getByTestId('outline-row').filter({ has: page.getByText(name, { exact: true }) });

/** The editor of a step: by the name of the step in the outline. */
export async function openStep(page, name) {
	await outlineRow(page, name).click();
	const editor = page.getByTestId('step-editor');
	await expect(editor.getByRole('heading', { name })).toBeVisible();
	return editor;
}

/** The editor of the first scan. */
export async function openScan(page) {
	await page.getByTestId('outline-row').first().click();
	const editor = page.getByTestId('scan-editor');
	await expect(editor).toBeVisible();
	return editor;
}

/** The row of a step in the table of the next run: in the tab 'plan'. */
export const planRow = (page, step) =>
	page.getByTestId('plan').locator('tbody tr', { has: page.getByRole('cell', { name: step, exact: true }) });

/** The record of the run on the page, the row of a step in it, and its jobs: in the tab 'run'. */
export const runDetail = (page) => page.getByTestId('run-detail');
export const runState = (page) => page.getByTestId('run-state');
export const runRow = (page, step) =>
	runDetail(page).locator('tbody tr', { has: page.getByRole('cell', { name: step, exact: true }) });
export const jobs = (page) => page.getByTestId('jobs');
