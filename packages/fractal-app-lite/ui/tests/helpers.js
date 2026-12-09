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

const tab = (page, name) => page.locator('nav').getByRole('button', { name, exact: true });

export async function openProject(page, name) {
	await page.goto('/');
	await page.getByLabel('dataset').selectOption(name);
}

export const showWorkflow = (page) => tab(page, 'Workflow').click();
export const showDataset = (page) => tab(page, 'Dataset').click();
export const showRuns = (page) => tab(page, 'Runs').click();
export const showTasks = (page) => tab(page, 'Tasks').click();

/** The button that starts a run, and that stops the run that is active. */
export const runButton = (page) => page.getByTestId('run-button');

/** The editor of a step, open: by the name of the step. */
export async function openStep(page, name) {
	const card = page.locator('section.step', { has: page.getByRole('heading', { name }) });
	if (!(await card.getByRole('button', { name: 'rename' }).isVisible())) {
		await card.getByRole('heading', { name }).click();
	}
	return card;
}

/** The editor of the first scan. */
export const openScan = async (page) => page.locator('section.scan').first();

/** The row of a step in the table of the next run. */
export const planRow = (page, step) =>
	page.getByTestId('plan').locator('tbody tr', { has: page.getByRole('cell', { name: step, exact: true }) });

/** The record of the run on the page, the row of a step in it, and its jobs. */
export const runDetail = (page) => page.getByTestId('run-detail');
export const runState = (page) => page.getByTestId('run-state');
export const runRow = (page, step) =>
	runDetail(page).locator('tbody tr', { has: page.getByRole('cell', { name: step, exact: true }) });
export const jobs = (page) => page.getByTestId('jobs');
