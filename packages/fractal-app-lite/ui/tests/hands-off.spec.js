// "Hands off" (step A6): a switch at the foot of the list of the button of the agent.
// While it is on, the server refuses the writes and the runs of an agent, and the
// button says so in place of the last action; the agent still reads and previews. It
// is of the project, not of the window: a reload and a second window show it. A run
// of the agent that goes on when the person sets it is not stopped: the button says
// the run.
import { test, expect } from '@playwright/test';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { demo, openProject } from './helpers.js';

// A file in the home of the server holds the jobs of a run until it goes (as in
// `agent.spec.js`): the run of the agent goes on while the test reads the page.
const home = process.env.FRACTAL_LITE_UI_HOME;
const slow = (on) => (on ? writeFileSync(join(home, 'slow'), '') : rmSync(join(home, 'slow'), { force: true }));
test.afterEach(() => slow(false));

/** The requests of an agent, with its name; each one gives its answer. */
function agent(request, api, name) {
	const headers = { ...api.headers, 'x-fractal-author': 'Claude' };
	const at = `/api/datasets/${name}`;
	return {
		save: (version) => request.post(`${at}/versions`, { headers, data: { name: version } }),
		write: (workflow) => request.put(`${at}/workflow`, { headers, data: workflow }),
		preview: () => request.post(`${at}/preview`, { headers, data: {} }),
		run: () => request.post(`${at}/runs`, { headers, data: {} }),
		handsOff: (on) => request.put(`${at}/hands-off`, { headers, data: { on } })
	};
}

const button = (page) => page.getByTestId('agent-button');
const list = (page) => page.getByTestId('agent-list');
const toggle = (page) => list(page).getByTestId('hands-off');

/** The project in the page, after the first message of its events. The first frame
 * can come before a wait that starts after the socket opens: the page listens to the
 * socket from its start. */
async function open(page, name, go = () => openProject(page, name)) {
	const first = new Promise((done) => {
		const listen = (one) => {
			if (!one.url().includes(`/datasets/${name}/events`)) return;
			page.off('websocket', listen);
			one.once('framereceived', done);
		};
		page.on('websocket', listen);
	});
	await go();
	await first;
}

const said = (page) => page.getByTestId('hands-off-said');

/** The status region says nothing: the page found the flag, nothing changed. */
async function saysNothing(page) {
	for (let time = 0; time < 5; time++) {
		await expect(said(page)).toHaveText('');
		await page.waitForTimeout(200);
	}
}

test('the person sets "Hands off": the writes and the runs of the agent are refused, and every page says it', async ({ page, context, request }) => {
	const name = 'hands-off';
	const api = await demo(request, name);
	const claude = agent(request, api, name);
	expect((await claude.save('Before')).ok()).toBe(true);
	await open(page, name);
	await expect(button(page)).toHaveAttribute('data-action', 'version');
	await expect(button(page)).toHaveAttribute('data-hands-off', 'false');

	// The switch is at the foot of the list, off; the person sets it on.
	await button(page).click();
	await expect(toggle(page)).toHaveAttribute('role', 'switch');
	await expect(toggle(page)).toHaveAttribute('aria-checked', 'false');
	await expect(toggle(page)).toContainText('Hands off');
	await expect(toggle(page)).toContainText('Claude may read, not change or run');
	await toggle(page).click();
	await expect(toggle(page)).toHaveAttribute('data-state', 'on');
	await expect(toggle(page)).toHaveAttribute('aria-checked', 'true');
	await expect(toggle(page)).toBeFocused();
	await expect(page.getByTestId('hands-off-said')).toHaveText('Hands off is on: Claude may read, not change or run');
	// The button says so, in place of the last action.
	await expect(button(page)).toHaveAttribute('data-state', 'hands-off');
	await expect(page.getByTestId('agent-doing')).toHaveText('hands off');
	expect((await api.get(`/datasets/${name}`)).hands_off).toBe(true);

	// A second page shows it.
	const other = await context.newPage();
	await open(other, name);
	await expect(button(other)).toHaveAttribute('data-state', 'hands-off');
	await saysNothing(other);

	// The agent cannot set it, and its write and its run are refused with the reason;
	// the pages do not change. It still reads and previews.
	expect((await claude.handsOff(false)).ok()).toBe(false);
	const workflow = await api.get(`/datasets/${name}/workflow`);
	const segment = workflow.steps.find((one) => one.id === 'segment');
	const before = segment.parameters.threshold;
	segment.parameters.threshold = 0.7;
	const wrote = await claude.write(workflow);
	expect(wrote.status()).toBe(409);
	expect((await wrote.json()).detail).toContain('Hands off');
	expect((await claude.run()).status()).toBe(409);
	expect((await claude.preview()).ok()).toBe(true);
	// The preview is the one news of the pages: no write and no run came before it.
	for (const one of [page, other]) {
		await expect(button(one)).toHaveAttribute('data-action', 'preview');
		await expect(button(one)).toHaveAttribute('data-count', '2');
		await expect(button(one)).toHaveAttribute('data-state', 'hands-off');
	}
	expect((await api.get(`/datasets/${name}/workflow`)).steps.find((one) => one.id === 'segment').parameters.threshold).toBe(before);
	expect((await api.get(`/datasets/${name}/runs`)).length).toBe(0);

	// After a reload it is still on, and the status region says nothing: it did not
	// change.
	await open(page, name, () => page.reload());
	await expect(button(page)).toHaveAttribute('data-state', 'hands-off');
	await saysNothing(page);
	await button(page).click();
	await expect(toggle(page)).toHaveAttribute('data-state', 'on');

	// The person sets it off from the keyboard: both pages say the last action again,
	// and the agent writes again.
	// The switch is reached with Tab, and shows the ring of the keyboard.
	await button(page).focus();
	for (let tab = 0; tab < 10 && !(await toggle(page).evaluate((one) => one === document.activeElement)); tab++) await page.keyboard.press('Tab');
	await expect(toggle(page)).toBeFocused();
	const ring = await toggle(page).evaluate((one) => {
		const style = getComputedStyle(one);
		return { style: style.outlineStyle, colour: style.outlineColor };
	});
	expect(ring).toEqual({ style: 'solid', colour: 'rgb(44, 127, 137)' });
	await page.keyboard.press('Space');
	await expect(toggle(page)).toHaveAttribute('data-state', 'off');
	await expect(page.getByTestId('hands-off-said')).toHaveText('Hands off is off: Claude may change and run again');
	await expect(button(other)).toHaveAttribute('data-hands-off', 'false');
	for (const one of [page, other]) await expect(button(one)).toHaveAttribute('data-state', 'done');
	await expect(other.getByTestId('hands-off-said')).toHaveText('Hands off is off: Claude may change and run again');
	expect((await claude.write(workflow)).ok()).toBe(true);
	await expect(button(other)).toHaveAttribute('data-action', 'write');
});

test('"Hands off" shows with no action of an agent in the page, so that the person can set it off', async ({ page, request }) => {
	const name = 'hands-off-alone';
	const api = await demo(request, name);
	await api.put(`/datasets/${name}/hands-off`, { on: true });
	await open(page, name);
	await expect(button(page)).toHaveAttribute('data-state', 'hands-off');
	await expect(page.getByTestId('agent-doing')).toHaveText('Hands off');
	await expect(button(page).locator('[data-kind="agent"]')).toHaveCount(0);
	await saysNothing(page);
	// With no mark, the words stay in a narrow window.
	for (const width of [950, 780]) {
		await page.setViewportSize({ width, height: 800 });
		await expect(page.getByTestId('agent-doing')).toBeVisible();
		await expect(page.getByTestId('agent-doing')).toHaveText('Hands off');
	}
	await page.setViewportSize({ width: 1280, height: 800 });
	await button(page).click();
	await expect(list(page).getByTestId('agent-line')).toHaveCount(0);
	await expect(toggle(page)).toContainText('An agent may read, not change or run');
	await toggle(page).click();
	await expect(toggle(page)).toHaveAttribute('data-state', 'off');
	// The list stays open while the focus is in it. Escape closes it and gives the
	// focus to the button, which stays while it has it; it goes when the focus leaves.
	await expect(toggle(page)).toBeFocused();
	await page.keyboard.press('Escape');
	await expect(list(page)).toHaveCount(0);
	await expect(button(page)).toBeFocused();
	await expect(button(page)).toHaveAttribute('data-hands-off', 'false');
	await page.keyboard.press('Tab');
	await expect(button(page)).toHaveCount(0);
});

test('a run of the agent that goes on when the person sets "Hands off" is not stopped, and the button says it', async ({ page, request }) => {
	const name = 'hands-off-run';
	const api = await demo(request, name);
	const claude = agent(request, api, name);
	await open(page, name);
	slow(true);
	const answer = await claude.run();
	expect(answer.ok()).toBe(true);
	const { run } = await answer.json();
	await expect(button(page)).toHaveAttribute('data-state', 'running');
	await button(page).click();
	await toggle(page).click();
	await expect(toggle(page)).toHaveAttribute('data-state', 'on');
	// The run wins over "Hands off" in the button.
	await expect(button(page)).toHaveAttribute('data-state', 'running');
	await expect(button(page)).toHaveAttribute('data-hands-off', 'true');
	await expect(page.getByTestId('agent-doing')).toHaveText('run 1 goes on');
	slow(false);
	await expect.poll(async () => (await api.get(`/runs/${run}`)).state).toBe('complete');
	await expect(button(page)).toHaveAttribute('data-state', 'hands-off');
});
