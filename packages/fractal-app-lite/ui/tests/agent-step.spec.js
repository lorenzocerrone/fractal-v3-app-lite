// A step that an agent changed says so (step A2): a write of an agent never moves the
// centre; the step that it changed has the mark of the agent in the list, and its
// editor a notice with what changed, "See the changes", "Take it back" and "Seen". A
// step that it removed from the centre gives its place to the workflow view, which
// says so; after a reload the workflow view says who wrote last. An output that a run
// of an agent made has the mark and the run.
import { test, expect } from '@playwright/test';
import { demo, openProject, openStep, openWorkflow, outlineRow } from './helpers.js';

/** The requests of an agent: each one says its name, and a write says the revision
 * that it read. */
async function agent(request, name, author = 'Claude') {
	const { token } = await (await request.get('/api/session')).json();
	const headers = { 'x-fractal-token': token, 'x-fractal-author': author };
	const at = `/api/datasets/${name}`;
	return {
		headers,
		/** Read the workflow, change it, and write it from the revision that was read. */
		write: async (change) => {
			const answer = await request.get(`${at}/workflow`);
			const workflow = await answer.json();
			change(workflow);
			const wrote = await request.put(`${at}/workflow`, { headers: { ...headers, 'if-match': answer.headers().etag }, data: workflow });
			expect(wrote.status(), 'the write of the agent').toBe(200);
		},
		run: async () => {
			const answer = await request.post(`${at}/runs`, { headers, data: {} });
			expect(answer.ok()).toBe(true);
			return (await answer.json()).run;
		}
	};
}

const stored = async (request, name) => (await request.get(`/api/datasets/${name}/workflow`)).json();
const segment = (workflow) => workflow.steps.find((one) => one.id === 'segment');
const threshold = (value) => (workflow) => (segment(workflow).parameters.threshold = value);
const centre = (page) => page.getByTestId('centre');
const notice = (page) => page.getByTestId('agent-changed');
const mark = (page, step) => outlineRow(page, step).getByTestId('outline-agent');

/** The project in the page, after the first message of its events: the page hears
 * the writes of the agent from then on. */
async function open(page, name) {
	// The first frame can come before a wait that starts after the socket opens: the
	// page listens to the socket from its start.
	const first = new Promise((done) =>
		page.on('websocket', (one) => one.url().includes(`/datasets/${name}/events`) && one.once('framereceived', done))
	);
	await openProject(page, name);
	await first;
}

test('a step that an agent changed has the mark, and its editor says what changed until "Seen"', async ({ page, request }) => {
	const name = 'agent-step';
	await demo(request, name);
	const claude = await agent(request, name);
	await open(page, name);
	const editor = await openStep(page, 'Segment nuclei');
	await expect(notice(page)).toHaveCount(0);

	await claude.write(threshold(0.3));
	await expect(mark(page, 'Segment nuclei')).toHaveAttribute('data-author', 'Claude');
	await expect(mark(page, 'Segment nuclei').locator('[data-kind="agent"]')).toBeVisible();
	await expect(mark(page, 'Measure')).toHaveCount(0);
	// The centre did not move: the step is in the editor, with the value of the agent.
	await expect(centre(page)).toHaveAttribute('data-show', 'step');
	await expect(page).toHaveURL(/step=segment/);
	await expect(editor.locator('#p-threshold')).toHaveValue('0.3');
	await expect(notice(page)).toHaveAttribute('data-kind', 'step');
	await expect(notice(page)).toHaveAttribute('data-author', 'Claude');
	await expect(notice(page).getByTestId('agent-changed-what')).toContainText('threshold');

	// Another step has no notice.
	await openStep(page, 'Measure');
	await expect(notice(page)).toHaveCount(0);
	await openStep(page, 'Segment nuclei');

	// "See the changes": the Changes view, from the workflow before the write to now.
	await notice(page).getByTestId('agent-changed-see').click();
	await expect(centre(page)).toHaveAttribute('data-show', 'changes');
	const view = page.getByTestId('changes-view');
	await expect(view).toHaveAttribute('data-from', /^before-/);
	await expect(view).toHaveAttribute('data-to', 'now');
	await expect(view).toHaveAttribute('data-count', '1');
	await expect(view.getByTestId('changes-unknown')).toHaveCount(0);
	await openStep(page, 'Segment nuclei');

	// A second write: the notice still goes back to before the first one.
	await claude.write(threshold(0.2));
	await expect(editor.locator('#p-threshold')).toHaveValue('0.2');
	await notice(page).getByTestId('agent-changed-see').click();
	await expect(view).toHaveAttribute('data-count', '1');
	await openStep(page, 'Segment nuclei');

	// "Seen", from the keyboard: the notice and the mark go, and the title of the
	// step takes the focus.
	await notice(page).getByTestId('agent-changed-seen').focus();
	await page.keyboard.press('Enter');
	await expect(notice(page)).toHaveCount(0);
	await expect(mark(page, 'Segment nuclei')).toHaveCount(0);
	await expect(editor.getByRole('heading', { name: 'Segment nuclei' })).toBeFocused();
});

test('an edit of the person after the write does not change what the notice says the agent did', async ({ page, request }) => {
	const name = 'agent-step-edit';
	await demo(request, name);
	const claude = await agent(request, name);
	await open(page, name);
	const editor = await openStep(page, 'Segment nuclei');
	await claude.write(threshold(0.3));
	const what = notice(page).getByTestId('agent-changed-what');
	await expect(what).toHaveText('set threshold of the step Segment nuclei to 0.3');

	// The person sets the threshold again, and another parameter of the step.
	await editor.locator('#p-threshold').fill('0.7');
	await editor.locator('#p-threshold').blur();
	await editor.locator('#p-min_size').fill('9');
	await editor.locator('#p-min_size').blur();
	await expect.poll(async () => segment(await stored(request, name)).parameters.min_size).toBe(9);
	await expect(what).toHaveText('set threshold of the step Segment nuclei to 0.3');
	await expect(mark(page, 'Segment nuclei')).toBeVisible();
});

test('"Take it back" sends the values of before, and is refused over a newer write', async ({ page, request }) => {
	const name = 'agent-take-back';
	await demo(request, name);
	const claude = await agent(request, name);
	await open(page, name);
	const editor = await openStep(page, 'Segment nuclei');

	await claude.write(threshold(0.3));
	await expect(notice(page)).toBeVisible();
	await notice(page).getByTestId('agent-changed-back').click();
	await expect.poll(async () => segment(await stored(request, name)).parameters.threshold).toBe(0.5);
	await expect(editor.locator('#p-threshold')).toHaveValue('0.5');
	await expect(notice(page)).toHaveCount(0);
	await expect(mark(page, 'Segment nuclei')).toHaveCount(0);
	await expect(editor.getByRole('heading', { name: 'Segment nuclei' })).toBeFocused();

	// Again; the agent writes once more just before the page sends the take back.
	await claude.write(threshold(0.3));
	await expect(notice(page)).toBeVisible();
	await page.route(`**/api/datasets/${name}/workflow`, async (route) => {
		if (route.request().method() !== 'PUT') return route.continue();
		await claude.write(threshold(0.9));
		await route.continue();
	});
	await notice(page).getByTestId('agent-changed-back').click();
	// The server refused it: the page says so, and holds the workflow of the agent.
	await expect(notice(page).getByTestId('agent-changed-refused')).toBeVisible();
	await expect(editor.locator('#p-threshold')).toHaveValue('0.9');
	await page.unroute(`**/api/datasets/${name}/workflow`);
	await page.waitForTimeout(800);
	expect(segment(await stored(request, name)).parameters.threshold).toBe(0.9);
	await expect(page.getByTestId('theirs')).toHaveCount(0);
	await expect(mark(page, 'Segment nuclei')).toBeVisible();
});

test('a write of an agent never moves the centre; a step that it removes from the centre gives way to the workflow', async ({ page, request }) => {
	const name = 'agent-centre';
	await demo(request, name);
	const claude = await agent(request, name);
	await open(page, name);
	// No step in the address: the editor shows the first step.
	const editor = page.getByTestId('step-editor');
	await expect(editor.getByRole('heading', { name: 'Convert' })).toBeVisible();

	// The agent adds a step before it: the editor keeps its step, and the new step has the mark.
	await claude.write((workflow) => {
		const one = workflow.steps.find((step) => step.id === 'convert');
		workflow.steps.unshift({ ...one, id: 'trial', name: 'Trial' });
	});
	await expect(outlineRow(page, 'Trial')).toHaveCount(1);
	await expect(mark(page, 'Trial')).toBeVisible();
	await expect(centre(page)).toHaveAttribute('data-show', 'step');
	await expect(editor.getByRole('heading', { name: 'Convert' })).toBeVisible();

	// With the workflow in the centre, the centre stays there.
	await openWorkflow(page);
	await claude.write(threshold(0.3));
	await expect(mark(page, 'Segment nuclei')).toBeVisible();
	await expect(centre(page)).toHaveAttribute('data-show', 'workflow');

	// The agent removes the step in the centre: the workflow view takes its place, and says so.
	await openStep(page, 'Measure');
	await claude.write((workflow) => (workflow.steps = workflow.steps.filter((one) => one.id !== 'measure')));
	await expect(centre(page)).toHaveAttribute('data-show', 'workflow');
	await expect(notice(page)).toHaveAttribute('data-kind', 'removed');
	await expect(notice(page).getByTestId('agent-changed-back')).toHaveCount(0);
	await notice(page).getByTestId('agent-changed-see').click();
	await expect(page.getByTestId('changes-view')).toHaveAttribute('data-from', /^before-/);
	await expect(page.getByTestId('changes-removed').locator('[data-id="measure"]')).toBeVisible();
	await openWorkflow(page);
	await notice(page).getByTestId('agent-changed-seen').click();
	await expect(notice(page)).toHaveCount(0);
});

test('after a reload the workflow view says who wrote the workflow last, until "Seen"', async ({ page, request }) => {
	const name = 'agent-reload';
	await demo(request, name);
	const claude = await agent(request, name);
	// The last write is of a person: no notice.
	await open(page, name);
	await openWorkflow(page);
	await expect(notice(page)).toHaveCount(0);

	await claude.write(threshold(0.3));
	await expect(mark(page, 'Segment nuclei')).toBeVisible();
	await page.reload();
	await expect(page.getByTestId('project-name')).toHaveText(name);
	// The page no longer holds the workflow before the write: no mark, and on the
	// workflow view a notice with no changes and no take back.
	await expect(notice(page)).toHaveAttribute('data-kind', 'workflow');
	await expect(notice(page)).toHaveAttribute('data-author', 'Claude');
	await expect(notice(page).getByTestId('agent-changed-see')).toHaveCount(0);
	await expect(notice(page).getByTestId('agent-changed-back')).toHaveCount(0);
	await expect(mark(page, 'Segment nuclei')).toHaveCount(0);
	await notice(page).getByTestId('agent-changed-seen').click();
	await expect(notice(page)).toHaveCount(0);
	await expect(page.getByTestId('workflow-view').getByRole('heading', { name: 'Workflow' })).toBeFocused();
	await page.reload();
	await expect(page.getByTestId('workflow-view')).toBeVisible();
	await page.waitForTimeout(500);
	await expect(notice(page)).toHaveCount(0);
});

test('an agent writes while an edit of the page waits: the notice of theirs has its mark', async ({ page, request }) => {
	const name = 'agent-theirs';
	await demo(request, name, {}, false);
	const claude = await agent(request, name);
	await open(page, name);
	const editor = await openStep(page, 'Segment nuclei');
	// The save of the page waits here until the agent has written.
	let first = true;
	await page.route(`**/api/datasets/${name}/workflow`, async (route) => {
		if (route.request().method() === 'PUT' && first) {
			first = false;
			await claude.write((workflow) => (segment(workflow).name = 'Segment'));
		}
		await route.continue();
	});
	await editor.locator('#p-threshold').fill('0.6');
	await editor.locator('#p-threshold').blur();
	await expect(page.getByTestId('theirs').locator('[data-kind="agent"]')).toHaveText('Claude');
	// The write waits for the choice: no mark yet. Once taken, the step has it.
	await expect(page.getByTestId('outline-agent')).toHaveCount(0);
	await page.getByTestId('take-theirs').click();
	await expect(mark(page, 'Segment')).toBeVisible();
	await expect(notice(page).getByTestId('agent-changed-what')).toHaveText('renamed the step Segment nuclei to Segment');
});

test('a long name of an agent is cut in the list, and the time stays', async ({ page, request }) => {
	const name = 'agent-long-name';
	await demo(request, name);
	const claude = await agent(request, name, 'research-assistant-with-a-long-name');
	await open(page, name);
	await openStep(page, 'Segment nuclei');
	await claude.write(threshold(0.3));
	const by = mark(page, 'Segment nuclei');
	await expect(by).toHaveAttribute('data-author', 'research-assistant-with-a-long-name');
	await expect(by.locator('.time')).toBeVisible();
	// The time is inside the card, and the name is cut.
	const card = await outlineRow(page, 'Segment nuclei').boundingBox();
	const time = await by.locator('.time').boundingBox();
	expect(time.x + time.width).toBeLessThanOrEqual(card.x + card.width);
	expect(await by.locator('[data-kind="agent"]').evaluate((one) => one.scrollWidth > one.clientWidth)).toBe(true);
});

test('an output that a run of an agent made has the mark and the run', async ({ page, request }) => {
	const name = 'agent-output';
	await demo(request, name);
	const claude = await agent(request, name);
	const run = await claude.run();
	await expect.poll(async () => (await (await request.get(`/api/runs/${run}`)).json()).state).toBe('complete');
	await open(page, name);
	const editor = await openStep(page, 'Segment nuclei');
	const chip = editor.getByTestId('output-agent').first();
	await expect(chip).toHaveAttribute('data-run', run);
	await expect(chip.locator('[data-kind="agent"]')).toHaveText('Claude');
	// A change of a parameter: the next run makes the nodes again, and they keep the mark.
	await claude.write(threshold(0.3));
	await expect(mark(page, 'Segment nuclei')).toBeVisible();
	await expect(chip).toHaveAttribute('data-run', run);
	await chip.getByRole('button').click();
	await expect(centre(page)).toHaveAttribute('data-show', 'run');
	await expect(page).toHaveURL(new RegExp(`run=${run}`));
});
