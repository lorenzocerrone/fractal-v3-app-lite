// The named versions of the workflow, in the history: a person saves one, an agent
// saves one, a run keeps one; each says who made it and how many changes there are
// since, and a restore is a write of the workflow that undo takes back. And when an
// agent asks the person to compare two results, the page offers to open the comparison.
import { test, expect } from '@playwright/test';
import { demo, finishRun, openProject, dropFocus, show } from './helpers.js';

/** The requests of an agent: each one says its name, and a write says the revision
 * that it read. */
async function agent(request, name) {
	const { token } = await (await request.get('/api/session')).json();
	const headers = { 'x-fractal-token': token, 'x-fractal-author': 'Claude' };
	const at = `/api/datasets/${name}`;
	const ok = async (answer, what) => {
		expect(answer.ok(), `${what}: ${answer.status()}`).toBe(true);
		return answer.json();
	};
	return {
		write: async (change) => {
			const answer = await request.get(`${at}/workflow`);
			const workflow = await answer.json();
			change(workflow);
			await ok(await request.put(`${at}/workflow`, { headers: { ...headers, 'if-match': answer.headers().etag }, data: workflow }), 'write');
		},
		save: async (version) => ok(await request.post(`${at}/versions`, { headers, data: { name: version } }), 'save'),
		compare: async (body) => ok(await request.post(`${at}/comparisons`, { headers, data: body }), 'compare'),
		choose: async (id, choice) =>
			ok(
				await request.post(`${at}/comparisons/${id}/choice`, {
					headers: { 'x-fractal-token': token },
					data: { choice }
				}),
				'choose'
			)
	};
}

const stored = async (request, name) => (await request.get(`/api/datasets/${name}/workflow`)).json();
const threshold = (workflow) => workflow.steps.find((one) => one.id === 'segment').parameters.threshold;
const setThreshold = (value) => (workflow) => (workflow.steps.find((one) => one.id === 'segment').parameters.threshold = value);

const list = (page) => page.getByTestId('history-view');
const version = (page, text) => list(page).locator('[data-testid="history-row"][data-kind="version"]').filter({ hasText: text });

async function openHistory(page) {
	await show(page, 'history');
	await expect(list(page)).toBeVisible();
}

async function saveVersion(page, name) {
	await list(page).getByTestId('save-version').click();
	await page.getByTestId('version-name').fill(name);
	await page.getByTestId('version-save').click();
	await expect(page.getByTestId('version-form')).toHaveCount(0);
}

test('a person and an agent save versions, each says what changed since, and a restore is one undo', async ({ page, request }) => {
	const name = 'versions';
	await demo(request, name);
	const claude = await agent(request, name);
	await openProject(page, name);

	await openHistory(page);
	await expect(list(page).getByTestId('history-empty')).toBeVisible();

	// The person keeps the workflow before the experiment.
	const before = threshold(await stored(request, name));
	await saveVersion(page, 'Before the trials');
	await expect(version(page, 'Before the trials').getByTestId('history-by')).toHaveAttribute('data-kind', 'person');
	await expect(version(page, 'Before the trials')).toHaveAttribute('data-against', '0');

	// The agent changes the threshold and keeps its version: the open history has it,
	// with the name of the agent, and the version of the person has one change since.
	await claude.write(setThreshold(0.42));
	await claude.save('Threshold 0.42');
	const theirs = version(page, 'Threshold 0.42');
	await expect(theirs.getByTestId('history-by')).toHaveAttribute('data-kind', 'agent');
	await expect(theirs.getByTestId('history-by')).toHaveText('Claude');
	await expect(theirs).toHaveAttribute('data-against', '0');
	const mine = version(page, 'Before the trials');
	await expect(mine).toHaveAttribute('data-against', '1');
	// The newest first.
	await expect(list(page).getByTestId('history-row').first()).toContainText('Threshold 0.42');

	// A row of a version opens its changes against now, which say the threshold.
	await mine.click();
	const view = page.getByTestId('changes-view');
	await expect(page.getByTestId('centre')).toHaveAttribute('data-show', 'changes');
	const row = view.locator('[data-testid="change-row"][data-what="threshold"]');
	await expect(row.locator('.after')).toHaveText('0.42');

	// Restore: the server holds the version of the person, and the agent's is now the one that differs.
	await view.getByTestId('restore').click();
	await expect.poll(async () => threshold(await stored(request, name))).toBe(before);
	await expect(view).toHaveAttribute('data-count', '0');
	await expect(page.getByTestId('restore-done')).toBeVisible();

	// Undo takes the restore back, and the page saves it.
	await dropFocus(page);
	await page.keyboard.press('Control+z');
	await expect.poll(async () => threshold(await stored(request, name))).toBe(0.42);
	await expect(view).toHaveAttribute('data-count', '1');

	// The history lists both, and the version of the agent is the same as now again.
	await view.getByTestId('changes-history').click();
	await expect(page.getByTestId('centre')).toHaveAttribute('data-show', 'history');
	await expect(list(page).getByTestId('history-row')).toHaveCount(2);
	await expect(theirs).toHaveAttribute('data-against', '0');
});

test('the copy of a run is the row of the run', async ({ page, request }) => {
	const name = 'versions-run';
	const api = await demo(request, name);
	await finishRun(api, name);
	await openProject(page, name);
	await openHistory(page);
	const rows = list(page).getByTestId('history-row');
	await expect(rows).toHaveCount(1);
	await expect(rows).toHaveAttribute('data-kind', 'run');
	await expect(rows).toHaveAttribute('data-id', /^run-/);
	await expect(rows).toHaveAttribute('data-against', '0');
});

test('the page offers the comparison that an agent opened, until the person chooses', async ({ page, request }) => {
	const name = 'versions-compare';
	const api = await demo(request, name);
	const claude = await agent(request, name);
	// Two labels of one image: the segmentation, and a trial of it with its own label.
	await claude.write((workflow) => {
		const segment = workflow.steps.find((one) => one.id === 'segment');
		workflow.steps.push({ ...segment, id: 'trial', name: 'Trial', parameters: { ...segment.parameters, label_name: 'trial' } });
	});
	await finishRun(api, name);
	const nodes = await api.get(`/datasets/${name}/nodes`);
	const labels = nodes.filter((one) => one.type === 'label').map((one) => one.path);
	const image = nodes.find((one) => one.type === 'image').path;
	const [a, b] = ['nuclei', 'trial'].map((label) => labels.find((one) => one === `${image}/labels/${label}`));

	await openProject(page, name);
	await expect(page.getByTestId('compare-offer')).toHaveCount(0);

	const first = await claude.compare({ question: 'Which threshold?', image, a: { node: a }, b: { node: b } });
	const offer = page.getByTestId('compare-offer');
	await expect(offer).toBeVisible();
	await expect(offer).toHaveAttribute('title', 'Which threshold?');
	await expect(offer).toHaveAttribute('data-ids', first.id);

	// Later: the offer goes, and a new comparison is offered again.
	await offer.getByTestId('compare-later').click();
	await expect(offer).toHaveCount(0);
	const second = await claude.compare({ question: 'And now?', image, a: { node: b }, b: { node: a } });
	await expect(offer).toHaveAttribute('data-ids', second.id);

	// The person chooses, in another window: nothing waits, and the offer goes.
	await claude.choose(second.id, 'a');
	await expect(offer).toHaveCount(0);

	// A page that opens the project finds the comparisons that wait, the one put
	// aside before too: "Later" lasts as long as the page. Two open the list.
	const third = await claude.compare({ question: 'Once more?', image, a: { node: a }, b: { node: b } });
	await page.reload();
	await expect(offer).toHaveAttribute('data-ids', `${first.id} ${third.id}`);
	// Two open the history, which lists them.
	await offer.getByTestId('compare-open').click();
	await expect(page.getByTestId('centre')).toHaveAttribute('data-show', 'history');
});
