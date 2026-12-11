// The named versions of the workflow, in the page: a person saves one, an agent saves
// one, a run keeps one; each says who made it and what changed since it, and a
// restore is a write of the workflow that undo takes back. And when an agent asks the
// person to compare two results, the page offers to open the comparison.
import { test, expect } from '@playwright/test';
import { demo, finishRun, openProject, dropFocus } from './helpers.js';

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

const panel = (page) => page.getByTestId('versions');
const version = (page, text) => panel(page).getByTestId('version').filter({ hasText: text });

async function openVersions(page) {
	await page.getByTestId('versions-rail').click();
	await expect(panel(page)).toBeVisible();
}

async function saveVersion(page, name) {
	await panel(page).getByTestId('save-version').click();
	await page.getByTestId('version-name').fill(name);
	await page.getByTestId('version-save').click();
	await expect(page.getByTestId('version-form')).toHaveCount(0);
}

test('a person and an agent save versions, each says what changed since, and a restore is one undo', async ({ page, request }) => {
	const name = 'versions';
	await demo(request, name);
	const claude = await agent(request, name);
	await openProject(page, name);

	await openVersions(page);
	await expect(panel(page).getByTestId('versions-empty')).toBeVisible();

	// The person keeps the workflow before the experiment.
	const before = threshold(await stored(request, name));
	await saveVersion(page, 'Before the trials');
	await expect(version(page, 'Before the trials')).toHaveAttribute('data-kind', 'person');
	await expect(version(page, 'Before the trials')).toHaveAttribute('data-same', 'true');

	// The agent changes the threshold and keeps its version: the open panel has it,
	// with the name of the agent, and the version of the person has one change since.
	await claude.write(setThreshold(0.42));
	await claude.save('Threshold 0.42');
	const theirs = version(page, 'Threshold 0.42');
	await expect(theirs).toHaveAttribute('data-kind', 'agent');
	await expect(theirs.getByTestId('version-mark')).toHaveText('Claude');
	await expect(theirs).toHaveAttribute('data-same', 'true');
	const mine = version(page, 'Before the trials');
	await expect(mine).toHaveAttribute('data-same', 'false');
	await expect(mine.getByTestId('version-changes')).toHaveAttribute('data-count', '1');
	await mine.getByTestId('version-changes').click();
	await expect(mine.getByTestId('version-since')).toContainText('threshold');
	await expect(mine.getByTestId('version-since')).toContainText('0.42');
	// The newest first.
	await expect(panel(page).getByTestId('version').first()).toHaveAttribute('data-kind', 'agent');

	// Restore: the server holds the version of the person, and the agent's is now the one that differs.
	await mine.getByTestId('version-restore').click();
	await expect.poll(async () => threshold(await stored(request, name))).toBe(before);
	await expect(mine).toHaveAttribute('data-same', 'true');
	await expect(theirs).toHaveAttribute('data-same', 'false');

	// Undo takes the restore back, and the page saves it.
	await dropFocus(page);
	await page.keyboard.press('Control+z');
	await expect.poll(async () => threshold(await stored(request, name))).toBe(0.42);
	await expect(theirs).toHaveAttribute('data-same', 'true');

	// The panel closes, and opens again with the same list.
	await page.getByTestId('versions-close').click();
	await expect(panel(page)).toHaveCount(0);
	await openVersions(page);
	await expect(panel(page).getByTestId('version')).toHaveCount(2);

	// Escape closes the panel that the rail opened, and the keyboard is on the rail again.
	await page.keyboard.press('Escape');
	await expect(panel(page)).toHaveCount(0);
	await expect(page.getByTestId('versions-rail')).toBeFocused();
});

test('the copy of a run is a version, marked as the run', async ({ page, request }) => {
	const name = 'versions-run';
	const api = await demo(request, name);
	await finishRun(api, name);
	await openProject(page, name);
	await openVersions(page);
	const copy = panel(page).locator('[data-testid="version"][data-kind="run"]');
	await expect(copy).toHaveCount(1);
	await expect(copy).toHaveAttribute('data-id', /^run-/);
	await expect(copy).toHaveAttribute('data-same', 'true');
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
	await expect(offer.getByTestId('compare-question')).toContainText('Which threshold?');
	await expect(offer.getByTestId('compare-open')).toHaveAttribute('href', `/compare/${name}?id=${first.id}`);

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
	await expect(offer.getByTestId('compare-open')).toHaveAttribute('href', `/compare/${name}`);
});
