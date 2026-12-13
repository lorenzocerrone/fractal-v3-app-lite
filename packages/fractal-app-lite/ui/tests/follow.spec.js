// The page follows an agent: a workflow that an agent writes is in the page at once,
// as one change of the undo; the button of the agent says what the agent wrote and
// what its preview found, and lists what it did; and when the agent writes while an edit of the page waits, the
// page saves nothing until the person takes theirs or keeps the draft.
import { test, expect } from '@playwright/test';
import { demo, openProject, openStep, outlineRow, dropFocus, runButton } from './helpers.js';

/** The requests of an agent: each one says its name, and a write says the revision
 * that it read. */
async function agent(request, name) {
	const { token } = await (await request.get('/api/session')).json();
	const headers = { 'x-fractal-token': token, 'x-fractal-author': 'Claude' };
	const at = `/api/datasets/${name}`;
	const read = async () => {
		const answer = await request.get(`${at}/workflow`);
		return { workflow: await answer.json(), revision: answer.headers().etag };
	};
	return {
		read,
		/** Read the workflow, change it, and write it from the revision that was read. */
		write: async (change) => {
			const { workflow, revision } = await read();
			change(workflow);
			const answer = await request.put(`${at}/workflow`, { headers: { ...headers, 'if-match': revision }, data: workflow });
			expect(answer.status(), 'the write of the agent').toBe(200);
		},
		preview: async () => expect((await request.post(`${at}/preview`, { headers, data: {} })).ok()).toBe(true)
	};
}

const stored = async (request, name) => (await request.get(`/api/datasets/${name}/workflow`)).json();
const ids = (workflow) => workflow.steps.map((one) => one.id);
const threshold = (workflow) => workflow.steps.find((one) => one.id === 'segment').parameters.threshold;

/** A trial of the segmentation: a second step of the task, with its own label. */
function addTrial(workflow) {
	const segment = workflow.steps.find((one) => one.id === 'segment');
	workflow.steps.push({ ...segment, id: 'trial', name: 'Trial', parameters: { label_name: 'trial', threshold: 0.7 } });
}

// What the button of the agent says it did last, with the time after it.
const line = (page) => page.getByTestId('agent-doing');
const button = (page) => page.getByTestId('agent-button');
const theirs = (page) => page.getByTestId('theirs');
const undo = async (page) => {
	await dropFocus(page);
	await page.keyboard.press('Control+z');
};

test('a write and a preview of an agent are in the page, and undo takes the write back', async ({ page, request }) => {
	const name = 'follow';
	await demo(request, name);
	const claude = await agent(request, name);
	await openProject(page, name);
	// A project that only a person edits has no button of an agent.
	await expect(button(page)).toHaveCount(0);

	// The agent adds a step: the outline has it, and the button says so, with the
	// mark of the agent; the status region says it too.
	await claude.write(addTrial);
	await expect(outlineRow(page, 'Trial')).toHaveCount(1);
	await expect(button(page)).toHaveAttribute('data-action', 'write');
	await expect(button(page).locator('[data-kind="agent"]')).toHaveText('Claude');
	await expect(line(page)).toContainText(/^added the step Trial · /);
	await expect(page.getByTestId('status-said')).toHaveText('Claude added the step Trial');
	await expect(theirs(page)).toHaveCount(0);

	// The agent previews: the numbers of its preview, after its write.
	await claude.preview();
	await expect(button(page)).toHaveAttribute('data-action', 'preview');
	await expect(line(page)).toContainText(/^previewed: \d+ jobs?, /);
	// They are the numbers of the Run button.
	const [, jobs] = (await line(page).textContent()).match(/previewed: (\d+) job/);
	await expect(runButton(page)).toHaveAttribute('data-jobs', jobs);
	// The button opens the list of what the agent did, the newest first.
	await expect(button(page)).toHaveAttribute('aria-expanded', 'false');
	await button(page).click();
	await expect(button(page)).toHaveAttribute('aria-expanded', 'true');
	const lines = page.getByTestId('agent-list').getByTestId('agent-line');
	await expect(lines).toHaveCount(2);
	await expect(lines.nth(0)).toHaveAttribute('data-action', 'preview');
	await expect(lines.nth(1)).toContainText('added the step Trial');
	await page.keyboard.press('Escape');
	await expect(page.getByTestId('agent-list')).toHaveCount(0);
	await expect(button(page)).toBeFocused();

	// The page saved nothing over the write of the agent.
	await page.waitForTimeout(800);
	expect(ids(await stored(request, name))).toContain('trial');

	// A second write, of a parameter: its own line, and its own change of the undo.
	await claude.write((workflow) => (workflow.steps.find((one) => one.id === 'segment').parameters.threshold = 0.3));
	await expect(line(page)).toContainText(/^set threshold of the step Segment nuclei to 0.3 · /);

	// Undo takes back the last write of the agent, then the one before, as edits of
	// the person: the page saves them, from the revision of the agent.
	await undo(page);
	await expect.poll(async () => threshold(await stored(request, name))).toBe(0.5);
	expect(ids(await stored(request, name))).toContain('trial');
	await undo(page);
	await expect(outlineRow(page, 'Trial')).toHaveCount(0);
	await expect.poll(async () => ids(await stored(request, name))).not.toContain('trial');
	await expect(theirs(page)).toHaveCount(0);

	// A reload: the page reads the workflow with its revision, and the list is new.
	await page.reload();
	await expect(page.getByTestId('project-name')).toHaveText(name);
	await expect(button(page)).toHaveCount(0);
	await claude.write(addTrial);
	await expect(line(page)).toContainText(/^added the step Trial/);
	await expect(button(page)).toHaveAttribute('data-count', '1');
});

test('an agent writes while an edit of the page waits: take theirs, or keep mine', async ({ page, request }) => {
	const name = 'follow-choice';
	await demo(request, name, {}, false);
	const claude = await agent(request, name);
	await openProject(page, name);
	const card = await openStep(page, 'Segment nuclei');

	// The save of the page waits here until the agent has written: the page then
	// sends a revision that is not the last one.
	let first = null;
	await page.route(`**/api/datasets/${name}/workflow`, async (route) => {
		if (route.request().method() === 'PUT' && first) {
			const write = first;
			first = null;
			await write();
		}
		await route.continue();
	});
	const edit = async (value, write) => {
		first = write;
		await card.locator('#p-threshold').fill(value);
		await card.locator('#p-threshold').blur();
	};

	// The person changes the threshold, and the agent adds a step before the save.
	await edit('0.6', () => claude.write(addTrial));
	await expect(theirs(page)).toBeVisible();
	await expect(theirs(page)).toHaveAttribute('data-author', 'Claude');
	await expect(line(page)).toContainText(/^added the step Trial/);
	// The notice says what they did, and not the edit of the person.
	await expect(page.getByTestId('theirs-changes')).toHaveText('Theirs: added the step Trial.');
	// Nothing is saved until the person chooses: the server holds the workflow of
	// the agent, and the page shows the draft.
	await page.waitForTimeout(800);
	expect(threshold(await stored(request, name))).toBe(0.5);
	expect(ids(await stored(request, name))).toContain('trial');
	await expect(outlineRow(page, 'Trial')).toHaveCount(0);
	await expect(card.locator('#p-threshold')).toHaveValue('0.6');

	// A second write of the agent while the person has not chosen: theirs is the last one.
	await claude.write((workflow) => (workflow.steps.find((one) => one.id === 'trial').name = 'Trial B'));
	await expect(line(page)).toContainText(/^renamed the step Trial to Trial B/);

	// The draft is in this page only: the page does not leave the project before
	// the choice, and the notice says why. A change of the selection is no leave.
	await expect(theirs(page)).toHaveAttribute('data-held', 'false');
	await page.locator('a.tab[href="/projects"]').click();
	await expect(page.getByTestId('theirs-held')).toBeVisible();
	await expect(page).toHaveURL(new RegExp(`/projects/${name}`));
	await expect(card.locator('#p-threshold')).toHaveValue('0.6');
	await outlineRow(page, 'Measure').click();
	await expect(page).toHaveURL(/step=measure/);
	await outlineRow(page, 'Segment nuclei').click();
	await expect(card.locator('#p-threshold')).toHaveValue('0.6');

	// Take theirs: the page shows the workflow of the agent, and saves nothing.
	await page.getByTestId('take-theirs').click();
	await expect(theirs(page)).toHaveCount(0);
	await expect(outlineRow(page, 'Trial B')).toHaveCount(1);
	await expect(card.locator('#p-threshold')).toHaveValue('0.5');
	await page.waitForTimeout(800);
	expect(threshold(await stored(request, name))).toBe(0.5);

	// The draft of the person is one undo away, and then it is saved as an edit.
	await undo(page);
	await expect(card.locator('#p-threshold')).toHaveValue('0.6');
	await expect.poll(async () => threshold(await stored(request, name))).toBe(0.6);
	expect(ids(await stored(request, name))).not.toContain('trial');

	// Again, and the person keeps the draft: it is saved over theirs.
	await page.waitForTimeout(600);
	await edit('0.8', () => claude.write(addTrial));
	await expect(theirs(page)).toHaveAttribute('data-author', 'Claude');
	await page.getByTestId('keep-mine').click();
	await expect(theirs(page)).toHaveCount(0);
	await expect.poll(async () => threshold(await stored(request, name))).toBe(0.8);
	expect(ids(await stored(request, name))).not.toContain('trial');
	await expect(outlineRow(page, 'Trial')).toHaveCount(0);

	// The page goes on from the revision of its own write: the next edit is saved.
	await edit('0.9', null);
	await expect.poll(async () => threshold(await stored(request, name))).toBe(0.9);
	await expect(theirs(page)).toHaveCount(0);
});

test('the news of an agent comes while an edit waits, before any save: the page sends nothing', async ({ page, request }) => {
	const name = 'follow-news';
	await demo(request, name, {}, false);
	const claude = await agent(request, name);
	// The messages of the server wait here while `hold` is on: the agent writes,
	// the person edits, and then the news comes, with an edit that waits and no
	// save on its way.
	let hold = false;
	let socket = null;
	const waiting = [];
	await page.routeWebSocket(new RegExp(`/api/datasets/${name}/events`), (ws) => {
		socket = ws;
		ws.connectToServer().onMessage((message) => (hold ? waiting.push(message) : ws.send(message)));
	});
	await openProject(page, name);
	const card = await openStep(page, 'Segment nuclei');
	let puts = 0;
	page.on('request', (one) => {
		if (one.method() === 'PUT' && one.url().endsWith(`/datasets/${name}/workflow`)) puts++;
	});

	hold = true;
	await claude.write(addTrial);
	await expect.poll(() => waiting.length).toBeGreaterThan(0);
	const field = card.locator('#p-threshold');
	await field.fill('0.61');
	await field.blur();
	hold = false;
	for (const message of waiting.splice(0)) socket.send(message);

	await expect(theirs(page)).toHaveAttribute('data-author', 'Claude');
	expect(puts).toBe(0);
	await page.waitForTimeout(800);
	expect(puts).toBe(0);
	expect(threshold(await stored(request, name))).toBe(0.5);

	// After the choice the page leaves as before.
	await page.getByTestId('take-theirs').click();
	await expect(outlineRow(page, 'Trial')).toHaveCount(1);
	await page.locator('a.tab[href="/projects"]').click();
	await expect(page).toHaveURL(/\/projects$/);
});
