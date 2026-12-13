// An agent in the page (step A1): the button of the agent in the top bar says what it
// does now and lists what it did, each line with a link to what it made; and an
// agent has one mark, a diamond and its name, wherever the page names it: the rows
// of the history, the run of the status line, a comparison. What it did stays after a
// reload (step A3): the list is made again from what the server keeps.
import { test, expect } from '@playwright/test';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { demo, finishRun, openProject } from './helpers.js';

// A file in the home of the server holds the jobs of a run until it goes (as in
// `run-view.spec.js`): the run of the agent goes on while the test reads the page.
const home = process.env.FRACTAL_LITE_UI_HOME;
const slow = (on) => (on ? writeFileSync(join(home, 'slow'), '') : rmSync(join(home, 'slow'), { force: true }));
test.afterEach(() => slow(false));

/** The requests of an agent: each one says its name. */
async function agent(request, api, name) {
	const headers = { ...api.headers, 'x-fractal-author': 'Claude' };
	const at = `/api/datasets/${name}`;
	const ok = async (answer, what) => {
		expect(answer.ok(), `${what}: ${answer.status()}`).toBe(true);
		return answer.json();
	};
	return {
		save: async (version) => ok(await request.post(`${at}/versions`, { headers, data: { name: version } }), 'save'),
		write: async (workflow) => ok(await request.put(`${at}/workflow`, { headers, data: workflow }), 'write'),
		preview: async () => ok(await request.post(`${at}/preview`, { headers, data: {} }), 'preview'),
		run: async () => ok(await request.post(`${at}/runs`, { headers, data: {} }), 'run'),
		compare: async (body) => ok(await request.post(`${at}/comparisons`, { headers, data: body }), 'compare')
	};
}

const button = (page) => page.getByTestId('agent-button');
const list = (page) => page.getByTestId('agent-list');
const centre = (page) => page.getByTestId('centre');

test('the button says what the agent does, and its list opens what it made', async ({ page, request }) => {
	const name = 'agent-button';
	const api = await demo(request, name);
	// Two labels of one image, made by a run of the person: the segmentation, and a
	// trial of it.
	const workflow = await api.get(`/datasets/${name}/workflow`);
	const segment = workflow.steps.find((one) => one.id === 'segment');
	workflow.steps.push({ ...segment, id: 'trial', name: 'Trial', parameters: { ...segment.parameters, label_name: 'trial' } });
	await api.put(`/datasets/${name}/workflow`, workflow);
	await finishRun(api, name);
	const nodes = await api.get(`/datasets/${name}/nodes`);
	const image = nodes.find((one) => one.type === 'image').path;
	const claude = await agent(request, api, name);

	// The page hears what the agent does from its first message of the events on.
	const socket = page.waitForEvent('websocket', (one) => one.url().includes(`/datasets/${name}/events`));
	await openProject(page, name);
	await (await socket).waitForEvent('framereceived');
	await expect(button(page)).toHaveCount(0);

	// The agent saves a version: the button says it, with its mark, and the time.
	await claude.save('Before the trials');
	await expect(button(page)).toHaveAttribute('data-state', 'done');
	await expect(button(page)).toHaveAttribute('data-action', 'version');
	await expect(button(page).locator('[data-kind="agent"]')).toHaveText('Claude');
	await expect(page.getByTestId('agent-doing')).toContainText('saved the version “Before the trials” · ');
	await expect(page.getByTestId('status-said')).toHaveText('Claude saved the version “Before the trials”');

	// It starts a run, of a trial that the person changed: while the run goes on, the
	// button says so, and the status line has the mark on the run.
	const changed = await api.get(`/datasets/${name}/workflow`);
	changed.steps.find((one) => one.id === 'trial').parameters.threshold = 0.7;
	await api.put(`/datasets/${name}/workflow`, changed);
	slow(true);
	const { run } = await claude.run();
	await expect(button(page)).toHaveAttribute('data-state', 'running');
	await expect(page.getByTestId('agent-doing')).toHaveText('run 2 goes on');
	const author = page.getByTestId('run-status').getByTestId('status-author');
	await expect(author).toHaveText('Claude');
	await expect(author).toHaveAttribute('data-kind', 'agent');
	await expect(author).toHaveAttribute('title', 'Claude, an agent, started this run');

	// The list: "now" first, then what it did, the newest first. The run opens in
	// the centre, and the list closes.
	await button(page).click();
	await expect(list(page).getByTestId('agent-now')).toHaveAttribute('data-state', 'running');
	const lines = list(page).getByTestId('agent-line');
	await expect(lines).toHaveCount(2);
	await expect(lines.nth(0)).toHaveAttribute('data-action', 'run');
	await expect(lines.nth(1)).toHaveAttribute('data-action', 'version');
	await lines.nth(0).getByTestId('agent-open').click();
	await expect(list(page)).toHaveCount(0);
	await expect(button(page)).toBeFocused();
	await expect(centre(page)).toHaveAttribute('data-show', 'run');
	await expect(page.getByTestId('run-view')).toHaveAttribute('data-run', run);
	slow(false);
	await expect(button(page)).toHaveAttribute('data-state', 'done');

	// A click on the words of a line leaves the list open; Tab out of it closes it.
	await button(page).click();
	await expect(list(page)).toBeVisible();
	await list(page).getByTestId('agent-line').first().locator('.text').click();
	await expect(list(page)).toBeVisible();
	await button(page).focus();
	for (let at = 0; at < 8; at++) await page.keyboard.press('Tab');
	await expect(list(page)).toHaveCount(0);

	// The version opens its changes.
	await button(page).click();
	await list(page).locator('[data-testid="agent-line"][data-action="version"]').getByTestId('agent-open').click();
	await expect(centre(page)).toHaveAttribute('data-show', 'changes');

	// It asks the person to compare: the button waits for the choice, and its list
	// opens the comparison. The status line and the comparison have its mark.
	const labels = ['nuclei', 'trial'].map((label) => `${image}/labels/${label}`);
	const { id } = await claude.compare({ question: 'Which threshold?', image, a: { node: labels[0] }, b: { node: labels[1] } });
	await expect(button(page)).toHaveAttribute('data-state', 'waiting');
	await expect(page.getByTestId('agent-doing')).toHaveText('waits for your choice');
	await expect(page.getByTestId('compare-asker')).toHaveAttribute('data-kind', 'agent');
	await button(page).click();
	await expect(button(page)).toHaveAttribute('aria-expanded', 'true');
	await list(page).getByTestId('agent-now').getByRole('button').click();
	await expect(centre(page)).toHaveAttribute('data-show', 'comparison');
	await expect(page.getByTestId('comparison')).toHaveAttribute('data-id', id);
	await expect(page.getByTestId('compare-author')).toHaveAttribute('data-kind', 'agent');

	// The history: the rows of the agent have its mark, and the ones of the person
	// say "you". "History" of the list opens it.
	await button(page).click();
	await list(page).getByTestId('agent-history').click();
	await expect(centre(page)).toHaveAttribute('data-show', 'history');
	const rows = page.getByTestId('history-view').getByTestId('history-row');
	await expect(rows.filter({ hasText: 'Before the trials' }).getByTestId('history-by')).toHaveAttribute('data-kind', 'agent');
	await expect(rows.filter({ hasText: 'Run 1' }).getByTestId('history-by')).toHaveText('you');
	await expect(rows.filter({ hasText: 'Run 2' }).getByTestId('history-by')).toHaveText('Claude');
	const comparison = page.locator(`[data-testid="comparison-row"][data-id="${id}"]`);
	await expect(comparison.getByTestId('comparison-by')).toHaveAttribute('data-kind', 'agent');
	await expect(comparison.getByTestId('comparison-by')).toHaveText('Claude');

	// After a reload the button still waits for the comparison of the agent, and its
	// list holds what the server keeps: the comparison, the run, the version.
	await page.reload();
	await expect(button(page)).toHaveAttribute('data-state', 'waiting');
	await expect(button(page)).toHaveAttribute('data-count', '3');
});

test('in a narrow window the button is the mark, and the Run button stays whole', async ({ page, request }) => {
	await page.setViewportSize({ width: 700, height: 600 });
	const name = 'agent-narrow-window';
	const api = await demo(request, name);
	const claude = await agent(request, api, name);
	const socket = page.waitForEvent('websocket', (one) => one.url().includes(`/datasets/${name}/events`));
	await openProject(page, name);
	await (await socket).waitForEvent('framereceived');
	await claude.save('Before the lower threshold of the segmentation of the nuclei');
	await expect(button(page).locator('[data-kind="agent"]')).toHaveText('Claude');
	await expect(page.getByTestId('agent-doing')).toBeHidden();
	// Nothing of the bar is out of the window, and the button is before "Activity".
	expect(await page.locator('header.bar').evaluate((bar) => bar.scrollWidth)).toBeLessThanOrEqual(700);
	const run = await page.getByTestId('run-count').boundingBox();
	expect(run.x + run.width).toBeLessThanOrEqual(700);
	const [mine, activity] = [await button(page).boundingBox(), await page.getByTestId('activity').boundingBox()];
	expect(mine.x + mine.width).toBeLessThanOrEqual(activity.x);
	// The list opens under the button, inside the window.
	await button(page).click();
	const shown = await list(page).boundingBox();
	expect(Math.abs(shown.x + shown.width - (mine.x + mine.width))).toBeLessThan(1);
	expect(shown.x).toBeGreaterThanOrEqual(0);
});

test('what the agent did stays after a reload, but its previews', async ({ page, request }) => {
	const name = 'agent-after-reload';
	const api = await demo(request, name);
	const claude = await agent(request, api, name);
	const socket = page.waitForEvent('websocket', (one) => one.url().includes(`/datasets/${name}/events`));
	await openProject(page, name);
	await (await socket).waitForEvent('framereceived');

	// The agent writes the workflow, previews it, saves a version and runs it, one
	// after the other.
	const workflow = await api.get(`/datasets/${name}/workflow`);
	workflow.steps.find((one) => one.id === 'segment').parameters.threshold = 0.7;
	await claude.write(workflow);
	await expect(button(page)).toHaveAttribute('data-action', 'write');
	await claude.preview();
	await expect(button(page)).toHaveAttribute('data-action', 'preview');
	const { id: version } = await claude.save('Before the run');
	await expect(button(page)).toHaveAttribute('data-action', 'version');
	const { run } = await claude.run();
	await expect.poll(async () => (await api.get(`/runs/${run}`)).state).toBe('complete');
	await expect(button(page)).toHaveAttribute('data-state', 'done');
	await expect(button(page)).toHaveAttribute('data-count', '4');
	await button(page).click();
	const lines = list(page).getByTestId('agent-line');
	await expect(lines).toHaveCount(4);
	const actions = () => lines.evaluateAll((all) => all.map((one) => one.dataset.action));
	expect(await actions()).toEqual(['run', 'version', 'preview', 'write']);

	// After a reload the button is there, and its list holds what the server keeps,
	// the newest first: the run, the version, the last write. The preview is gone.
	await page.reload();
	await expect(button(page)).toHaveAttribute('data-count', '3');
	await expect(button(page)).toHaveAttribute('data-action', 'run');
	await expect(button(page).locator('[data-kind="agent"]')).toHaveText('Claude');
	await button(page).click();
	await expect(lines).toHaveCount(3);
	expect(await actions()).toEqual(['run', 'version', 'write']);
	await expect(lines.nth(2).getByTestId('agent-open')).toHaveCount(0);

	// Each line keeps its link: the run, and the changes of the version.
	await lines.nth(0).getByTestId('agent-open').click();
	await expect(centre(page)).toHaveAttribute('data-show', 'run');
	await expect(page.getByTestId('run-view')).toHaveAttribute('data-run', run);
	await button(page).click();
	await lines.nth(1).getByTestId('agent-open').click();
	await expect(centre(page)).toHaveAttribute('data-show', 'changes');
	await expect(page).toHaveURL(new RegExp(`${version}`));

	// What the page sees now joins the list, without doubles: a preview is the newest.
	await claude.preview();
	await expect(button(page)).toHaveAttribute('data-count', '4');
	await expect(button(page)).toHaveAttribute('data-action', 'preview');
});

test('a project where no agent did anything has no button after a reload', async ({ page, request }) => {
	const name = 'agent-none-after-reload';
	const api = await demo(request, name);
	await finishRun(api, name);
	await api.post(`/datasets/${name}/versions`, { name: 'mine' });
	await openProject(page, name);
	await expect(page.getByTestId('run-status')).toBeVisible();
	await expect(button(page)).toHaveCount(0);
});
