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
		},
		put: async (path, data) => {
			const answer = await request.put(`/api${path}`, { headers, data });
			expect(answer.ok(), `PUT ${path}: ${answer.status()}`).toBe(true);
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

// The viewer draws on a canvas of WebGL, so a test looks at a picture of the
// window. The picture is of the part with vizarr, below the line of the window:
// a point of it is in pixels from the top left of that part.

/** Run `read(pixels, width, height, more)` in the page on a picture of the viewer. */
async function picture(view, read, more = null) {
	const data = (await view.getByTestId('vizarr').screenshot()).toString('base64');
	return view.evaluate(
		async ([data, read, more]) => {
			const image = new Image();
			image.src = `data:image/png;base64,${data}`;
			await image.decode();
			const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height });
			const context = canvas.getContext('2d', { willReadFrequently: true });
			context.drawImage(image, 0, 0);
			const pixels = context.getImageData(0, 0, image.width, image.height).data;
			return new Function('pixels', 'width', 'height', 'more', `return (${read})(pixels, width, height, more)`)(
				pixels,
				image.width,
				image.height,
				more
			);
		},
		[data, read.toString(), more]
	);
}

/**
 * What the viewer drew: how many pixels are not dark, how many have a colour (are
 * not grey), and one that is not dark, to click on. Only the part to the right of
 * the menu of vizarr and above its messages counts.
 */
export function drawn(view) {
	return picture(view, (pixels, width, height) => {
		const found = { bright: 0, coloured: 0, spot: null };
		for (let y = 0; y < Math.round(height * 0.85); y++) {
			for (let x = Math.round(width * 0.4); x < width; x++) {
				const at = 4 * (y * width + x);
				const most = Math.max(pixels[at], pixels[at + 1], pixels[at + 2]);
				const least = Math.min(pixels[at], pixels[at + 1], pixels[at + 2]);
				if (most > 100) found.bright++;
				if (most > 100 && !found.spot) found.spot = [x, y];
				if (most - least > 60) found.coloured++;
			}
		}
		return found;
	});
}

/** The colour `[red, green, blue]` of the viewer at each of the points `[x, y]`. */
export function colours(view, points) {
	return picture(
		view,
		(pixels, width, height, points) =>
			points.map(([x, y]) => {
				const at = 4 * (Math.round(y) * width + Math.round(x));
				return [pixels[at], pixels[at + 1], pixels[at + 2]];
			}),
		points
	);
}

/** The address of a project. */
export const projectPath = (name) => `/projects/${encodeURIComponent(name)}`;

export async function openProject(page, name) {
	await page.goto(projectPath(name));
	await expect(page.getByTestId('project-name')).toHaveText(name);
}

// The workspace of a project holds the workflow, the dataset and the runs in one
// page. The centre shows one thing at a time; the status line of the runs is at the
// bottom, always on the page.

/**
 * Show a part of the workspace in the centre: 'workflow' and 'plan' the workflow
 * with the plan of the next run; 'run' and 'log' the run of the page with its jobs
 * and the log of its job (the run of the status line, when the centre shows no run);
 * 'history' every run. A test says what it wants to see, and this helper knows where
 * the page has it.
 */
export async function show(page, kind) {
	const centre = page.getByTestId('centre');
	if (kind === 'workflow' || kind === 'plan') {
		await openWorkflow(page);
		return;
	}
	if (kind === 'history') {
		await page.getByTestId('status-history').click();
		await expect(centre).toHaveAttribute('data-show', 'history');
		return;
	}
	if ((await centre.getAttribute('data-show')) !== 'run') await page.getByTestId('status-run').click();
	await expect(centre).toHaveAttribute('data-show', 'run');
}

export const showDataset = (page) => expect(page.getByTestId('dataset')).toBeVisible();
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

/** The element that says a state inside a row, a chip or a pane: a test reads its
 * state and its count, not its words. `data-state` holds only the keys of `STATES`
 * in `lib/words.js` (and `scanned` / `unscanned` of `SCAN`); what a thing is
 * otherwise is in `data-kind` or `data-level`. "8 to run" is `torun`, not `new`. */
export const stateIn = (holder, state) => holder.locator(`[data-state="${state}"]`);

/** The count of a state inside a row: `data-count` of the element of the state. */
export const expectCount = (holder, state, count) => expect(stateIn(holder, state)).toHaveAttribute('data-count', String(count));

/** The Run button by what it does, not by its words: its kind (`ready`, `nothing`,
 * `refused`, `active`, …) and, when given, its jobs, the nodes that it deletes, the
 * blocked jobs and its reasons. */
export async function expectRun(page, kind, { jobs, deletes, blocked, reasons } = {}) {
	const button = runButton(page);
	await expect(button).toHaveAttribute('data-kind', kind);
	if (jobs !== undefined) await expect(button).toHaveAttribute('data-jobs', String(jobs));
	if (deletes !== undefined) await expect(button).toHaveAttribute('data-deletes', String(deletes));
	if (blocked !== undefined) await expect(button).toHaveAttribute('data-blocked', String(blocked));
	if (reasons !== undefined) await expect(button).toHaveAttribute('data-reasons', String(reasons));
}

/** The button beside the Run button that scans the raw data. */
export const scanNow = (page) => page.getByTestId('scan-now');

/** The lens of the dataset pane, a segmented control: choose one by its key
 * ('next', 'in', 'out', 'run' or 'all'), and read the one that is on. */
export const chooseLens = (page, kind) => page.getByTestId('lens').locator(`[data-value="${kind}"]`).click();
export const expectLens = (page, kind) => expect(page.getByTestId('lens')).toHaveAttribute('data-value', kind);

/** The view of the dataset pane: 'tree' or 'plate'. */
export const datasetView = (page, view) => page.getByTestId('dataset-view').locator(`[data-value="${view}"]`).click();

/** The workflow in the centre, by the title of the outline: its strip of facts, its
 * graph and the plan of the next run. */
export async function openWorkflow(page) {
	await page.getByTestId('outline-workflow').click();
	await expect(page.getByTestId('centre')).toHaveAttribute('data-show', 'workflow');
	return page.getByTestId('workflow-view');
}
