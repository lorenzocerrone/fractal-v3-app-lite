// The comparison: two labels of one image side by side, in two viewers of vizarr
// whose cameras move together, and the choice of a person. An agent asks and waits
// for the choice; a person can ask too, from the page. vizarr draws with WebGL: a
// test looks at a picture of each viewer, and reads the camera that each one told.
import { test, expect } from '@playwright/test';
import { demo, finishRun } from './helpers.js';

test.use({ viewport: { width: 1400, height: 900 } });

const IMAGE = 'plate.zarr/A/1/0';
const AS_CLAUDE = { 'x-fractal-author': 'Claude' };

/** A demo dataset whose image holds two more labels: two trials of the segmentation. */
async function trials(request, name) {
	const api = await demo(request, name);
	await runTrials(api, name);
	return api;
}

/** Two trials of the segmentation in the workflow of a dataset, and a run of it. */
async function runTrials(api, name) {
	const workflow = await api.get(`/datasets/${name}/workflow`);
	const segment = workflow.steps.find((step) => step.id === 'segment');
	const trial = (letter, threshold) => ({
		...segment,
		id: `trial_${letter}`,
		name: `Trial ${letter.toUpperCase()}`,
		parameters: { label_name: `trial_${letter}`, threshold }
	});
	workflow.steps.push(trial('a', 0.3), trial('b', 0.7));
	await api.put(`/datasets/${name}/workflow`, workflow);
	await finishRun(api, name);
}

/** Open a comparison of the two trials, as an agent or as a person. */
async function ask(request, api, name, { question = 'Which threshold finds the nuclei better?', agent = true } = {}) {
	const answer = await request.post(`/api/datasets/${name}/comparisons`, {
		headers: { ...api.headers, ...(agent ? AS_CLAUDE : {}) },
		data: {
			question,
			image: IMAGE,
			a: { node: `${IMAGE}/labels/trial_a`, note: 'threshold 0.3' },
			b: { node: `${IMAGE}/labels/trial_b`, note: 'threshold 0.7' }
		}
	});
	expect(answer.ok()).toBe(true);
	return (await answer.json()).id;
}

const viewerOf = (page, side) => page.locator(`[data-testid="compare-viewer"][data-side="${side}"]`);
const sideOf = (page, side) => page.locator(`[data-testid="compare-side"][data-side="${side}"]`);

/** The camera that the viewer of a side told last, or null. */
const cameraOf = async (page, side) => JSON.parse((await viewerOf(page, side).getAttribute('data-camera')) ?? 'null');

/** The camera of the two viewers, when both are on the same one and stay on it. */
async function settled(page) {
	let before = null;
	await expect
		.poll(async () => {
			const [a, b] = [JSON.stringify(await cameraOf(page, 'a')), JSON.stringify(await cameraOf(page, 'b'))];
			const still = a !== 'null' && a === b && a === before;
			before = a;
			return still;
		})
		.toBe(true);
	return cameraOf(page, 'a');
}

/**
 * What the viewer of a side drew, from a picture of it: how many pixels are not
 * dark, and how many have a colour (are not grey). The image of the demo is grey,
 * and each object of a label has a colour. Only the part to the right of the buttons
 * of vizarr and above its messages counts.
 */
async function drawn(page, side) {
	const data = (await viewerOf(page, side).screenshot()).toString('base64');
	return page.evaluate(async (data) => {
		const image = new Image();
		image.src = `data:image/png;base64,${data}`;
		await image.decode();
		const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height });
		const context = canvas.getContext('2d', { willReadFrequently: true });
		context.drawImage(image, 0, 0);
		const pixels = context.getImageData(0, 0, image.width, image.height).data;
		const found = { bright: 0, coloured: 0 };
		for (let y = 0; y < Math.round(image.height * 0.85); y++) {
			for (let x = Math.round(image.width * 0.15); x < image.width; x++) {
				const at = 4 * (y * image.width + x);
				const most = Math.max(pixels[at], pixels[at + 1], pixels[at + 2]);
				const least = Math.min(pixels[at], pixels[at + 1], pixels[at + 2]);
				if (most > 100) found.bright++;
				if (most - least > 60) found.coloured++;
			}
		}
		return found;
	}, data);
}

test('two labels of one image side by side, the cameras together, and the choice', async ({ page, request }) => {
	const name = 'compare';
	const api = await trials(request, name);
	const id = await ask(request, api, name);

	await page.goto(`/compare/${name}?id=${id}`);
	const comparison = page.getByTestId('comparison');
	await expect(comparison).toHaveAttribute('data-kind', 'open');
	await expect(page.getByTestId('compare-question')).toHaveText('Which threshold finds the nuclei better?');
	await expect(page.getByTestId('compare-author')).toContainText('Claude');
	await expect(page.getByTestId('compare-image')).toHaveText(IMAGE);
	await expect(page.getByTestId('compare-back')).toHaveAttribute('href', `/projects/${name}`);
	// Each side says its label and the note of the one that asked.
	await expect(sideOf(page, 'a').getByTestId('compare-label')).toHaveText('trial_a');
	await expect(sideOf(page, 'a').getByTestId('compare-note')).toHaveText('threshold 0.3');
	await expect(sideOf(page, 'b').getByTestId('compare-label')).toHaveText('trial_b');
	await expect(sideOf(page, 'b').getByTestId('compare-note')).toHaveText('threshold 0.7');

	// Each viewer draws the image, grey, and its own label over it, in colours: the
	// lower threshold of A finds more of the image.
	for (const side of ['a', 'b']) {
		await expect(viewerOf(page, side)).toHaveAttribute('data-label', 'on');
		await expect.poll(async () => (await drawn(page, side)).bright).toBeGreaterThan(500);
		await expect.poll(async () => (await drawn(page, side)).coloured).toBeGreaterThan(100);
		// The menu of vizarr is folded: the image has the whole viewer.
		await expect(viewerOf(page, side).getByRole('button', { name: 'Expand spatial controls' })).toBeVisible();
	}
	await expect.poll(async () => (await drawn(page, 'a')).coloured - (await drawn(page, 'b')).coloured).toBeGreaterThan(100);

	// The two cameras start the same: the whole image, in the middle of each viewer.
	await expect.poll(() => cameraOf(page, 'a')).not.toBeNull();
	await expect.poll(async () => cameraOf(page, 'b')).toEqual(await cameraOf(page, 'a'));
	const start = await cameraOf(page, 'a');
	expect(start.target[0]).toBeCloseTo((128 * 0.65) / 2, 3);
	expect(start.target[1]).toBeCloseTo((128 * 0.65) / 2, 3);

	// The switch for the image: the image alone in the two viewers, and back. The
	// cameras stay.
	const show = page.getByTestId('compare-show');
	await show.locator('[data-value="image"]').click();
	for (const side of ['a', 'b']) {
		await expect(viewerOf(page, side)).toHaveAttribute('data-label', 'off');
		await expect.poll(async () => (await drawn(page, side)).coloured).toBe(0);
		expect((await drawn(page, side)).bright).toBeGreaterThan(500);
	}
	await show.locator('[data-value="labels"]').click();
	for (const side of ['a', 'b']) {
		await expect(viewerOf(page, side)).toHaveAttribute('data-label', 'on');
		await expect.poll(async () => (await drawn(page, side)).coloured).toBeGreaterThan(100);
		expect(await cameraOf(page, side)).toEqual(start);
	}

	// The person zooms in B: A follows.
	const b = await viewerOf(page, 'b').boundingBox();
	await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
	await page.mouse.wheel(0, -400);
	await expect.poll(async () => (await cameraOf(page, 'b')).zoom).toBeGreaterThan(start.zoom);
	await expect.poll(async () => cameraOf(page, 'a')).toEqual(await cameraOf(page, 'b'));
	const zoomed = await cameraOf(page, 'b');

	// The person drags A, in many small moves: B follows, and no late answer of B
	// moves A back. At the end the two cameras are the one where the drag ended.
	const a = await viewerOf(page, 'a').boundingBox();
	const [x, y] = [a.x + a.width / 2, a.y + a.height / 2];
	await page.mouse.move(x, y);
	await page.mouse.down();
	const seen = [];
	for (let step = 1; step <= 30; step++) {
		await page.mouse.move(x - step * 4, y - step * 2);
		seen.push((await cameraOf(page, 'a')).target[0]);
	}
	await page.mouse.up();
	// The image goes left under the hand, so the camera goes right, and never back.
	expect(seen.every((one, at) => at === 0 || one >= seen[at - 1])).toBe(true);
	await expect.poll(async () => (await cameraOf(page, 'a')).target[0]).toBeGreaterThan(zoomed.target[0]);
	const dragged = await cameraOf(page, 'a');
	expect(dragged.target[1]).toBeGreaterThan(zoomed.target[1]);
	expect(dragged.zoom).toBe(zoomed.zoom);
	await expect.poll(() => cameraOf(page, 'b')).toEqual(dragged);
	await page.waitForTimeout(500); // each late answer came
	expect(await cameraOf(page, 'a')).toEqual(dragged);
	expect(await cameraOf(page, 'b')).toEqual(dragged);

	// The two viewers load again, as after a sleep of the machine: each fits its
	// image, and comes back to the camera of before.
	await page.getByRole('button', { name: 'Load again' }).click();
	await expect.poll(() => cameraOf(page, 'a')).toEqual(dragged);
	await expect.poll(() => cameraOf(page, 'b')).toEqual(dragged);
	for (const side of ['a', 'b']) await expect(viewerOf(page, side)).toHaveAttribute('data-label', 'on');
	await expect.poll(async () => (await drawn(page, 'a')).coloured).toBeGreaterThan(100);

	// After the load, a zoom in A and a zoom back to the very camera of before, with
	// the buttons of vizarr: B follows both, and stays on no camera of its own.
	const zoom = (name) => viewerOf(page, 'a').getByRole('button', { name, exact: true });
	await zoom('Zoom in').click();
	await expect.poll(async () => (await cameraOf(page, 'a')).zoom).toBeGreaterThan(dragged.zoom + 0.1);
	const closer = await settled(page);
	await zoom('Zoom out').click();
	await expect.poll(async () => (await cameraOf(page, 'a')).zoom).toBeLessThan(closer.zoom - 0.1);
	const back = await settled(page);
	expect(back.zoom).toBeCloseTo(dragged.zoom, 6);
	expect(back.target[0]).toBeCloseTo(dragged.target[0], 6);

	// The person presses in A while the viewers load again, slowly, as on files that
	// are far: the fit of A is no move of the person, and both come back as before.
	const files = await api.post(`/datasets/${name}/files`, { path: IMAGE });
	const slow = (url) => url.href.startsWith(files.url);
	await page.route(slow, async (route) => {
		await new Promise((done) => setTimeout(done, 250));
		await route.continue();
	});
	await page.getByRole('button', { name: 'Load again' }).click();
	await expect.poll(() => cameraOf(page, 'a')).toBeNull();
	await page.mouse.click(a.x + a.width / 2, a.y + a.height / 2);
	await expect(viewerOf(page, 'a')).toHaveAttribute('data-label', 'on');
	expect(await settled(page)).toEqual(back);
	await page.unroute(slow);

	// The choice: the person keeps A, and the server has it for the one that asked.
	await expect(page.getByTestId('compare-open')).toBeVisible();
	await page.getByTestId('keep-a').click();
	await expect(comparison).toHaveAttribute('data-kind', 'chosen');
	await expect(comparison).toHaveAttribute('data-choice', 'a');
	await expect(sideOf(page, 'a')).toHaveAttribute('data-kept', 'true');
	await expect(sideOf(page, 'b')).toHaveAttribute('data-kept', 'false');
	await expect(page.getByTestId('compare-chosen')).toBeVisible();
	await expect(page.getByTestId('keep-a')).toHaveCount(0);
	await expect(page.getByTestId('keep-b')).toHaveCount(0);
	const chosen = await api.get(`/datasets/${name}/comparisons/${id}`);
	expect([chosen.state, chosen.choice, chosen.author]).toEqual(['chosen', 'a', { kind: 'agent', name: 'Claude' }]);
	// The viewers stay where they are, and a reload shows the choice.
	expect(await cameraOf(page, 'b')).toEqual(back);
	await expect(viewerOf(page, 'b')).toHaveAttribute('data-label', 'on');
	await page.reload();
	await expect(comparison).toHaveAttribute('data-choice', 'a');
	await expect.poll(async () => (await drawn(page, 'b')).coloured).toBeGreaterThan(100);

	// A choice in another window: the page hears of it, and shows it.
	const next = await ask(request, api, name, { question: 'And of these two?' });
	await page.goto(`/compare/${name}?id=${next}`);
	await expect(comparison).toHaveAttribute('data-kind', 'open');
	await expect(page.getByTestId('keep-b')).toBeVisible();
	await api.post(`/datasets/${name}/comparisons/${next}/choice`, { choice: 'b' });
	await expect(comparison).toHaveAttribute('data-choice', 'b');
	await expect(sideOf(page, 'b')).toHaveAttribute('data-kept', 'true');
	await expect(page.getByTestId('keep-b')).toHaveCount(0);

	// A choice in another window that the page did not hear of yet: its own choice
	// is refused, since a comparison is chosen one time. The page says so, and
	// shows the choice that stands.
	const last = await ask(request, api, name, { question: 'And of these?' });
	await page.goto(`/compare/${name}?id=${last}`);
	await expect(page.getByTestId('keep-a')).toBeVisible();
	let release;
	const held = new Promise((done) => (release = done));
	await page.route(`**/api/datasets/${name}/comparisons/${last}`, async (route) => {
		await held;
		await route.continue();
	});
	await api.post(`/datasets/${name}/comparisons/${last}/choice`, { choice: 'b' });
	await page.getByTestId('keep-a').click();
	await expect(page.getByTestId('compare-refused')).toBeVisible();
	release();
	await expect(comparison).toHaveAttribute('data-choice', 'b');
	await expect(sideOf(page, 'a')).toHaveAttribute('data-kept', 'false');
	await expect(page.getByTestId('compare-refused')).toBeVisible();
	await request.delete(`/api/datasets/${name}/files`, { headers: api.headers });
});

test('a person opens a comparison from the page, with no agent', async ({ page, request }) => {
	const name = 'compare-person';
	const api = await trials(request, name);

	// The list: nothing waits, and the form offers the image that holds labels.
	await page.goto(`/compare/${name}`);
	await expect(page.getByTestId('comparisons-none')).toBeVisible();
	const form = page.getByTestId('new-comparison');
	const start = form.getByTestId('new-comparison-start');
	await expect(start).toBeDisabled();
	await expect(form.getByTestId('new-comparison-a')).toBeDisabled();
	await form.getByTestId('new-comparison-image').selectOption(IMAGE);
	// The three labels of the image; the one of A cannot be the one of B.
	const labels = form.getByTestId('new-comparison-a').locator('option:not([value=""])');
	await expect(labels).toHaveText(['nuclei', 'trial_a', 'trial_b']);
	await form.getByTestId('new-comparison-a').selectOption(`${IMAGE}/labels/trial_a`);
	await expect(start).toBeDisabled();
	await expect(form.getByTestId('new-comparison-b').locator(`option[value="${IMAGE}/labels/trial_a"]`)).toBeDisabled();
	await form.getByTestId('new-comparison-b').selectOption(`${IMAGE}/labels/trial_b`);
	await form.getByTestId('new-comparison-question').fill('Which trial keeps the small nuclei?');
	await start.click();

	// The comparison opens: a person asked, so the page names no agent.
	await expect(page).toHaveURL(new RegExp(`/compare/${name}\\?id=c1$`));
	const comparison = page.getByTestId('comparison');
	await expect(comparison).toHaveAttribute('data-kind', 'open');
	await expect(page.getByTestId('compare-question')).toHaveText('Which trial keeps the small nuclei?');
	await expect(page.getByTestId('compare-author')).toHaveCount(0);
	await expect(sideOf(page, 'a').getByTestId('compare-label')).toHaveText('trial_a');
	await expect(sideOf(page, 'b').getByTestId('compare-label')).toHaveText('trial_b');
	await expect.poll(async () => (await drawn(page, 'a')).coloured).toBeGreaterThan(100);
	expect((await api.get(`/datasets/${name}/comparisons/c1`)).author).toEqual({ kind: 'person' });

	// Back in the list, it waits for a choice; one that an agent opens comes there too.
	let nodeReads = 0;
	page.on('request', (one) => {
		if (new URL(one.url()).pathname === `/api/datasets/${name}/nodes`) nodeReads++;
	});
	await page.getByTestId('compare-all').click();
	const row = (id) => page.locator(`[data-testid="comparison-row"][data-id="${id}"]`);
	await expect(row('c1')).toHaveAttribute('data-kind', 'open');
	await expect(form).toBeVisible();
	const read = nodeReads;
	expect(read).toBeGreaterThan(0);
	const asked = await ask(request, api, name, { question: 'Claude has a question too' });
	await expect(row(asked)).toHaveAttribute('data-kind', 'open');
	await expect(page.getByTestId('comparisons-open').getByTestId('comparison-row')).toHaveCount(2);
	// The page read the comparisons again for it, and not the nodes of the project.
	expect(nodeReads).toBe(read);
	// A choice moves it to the ones that are chosen.
	await api.post(`/datasets/${name}/comparisons/${asked}/choice`, { choice: 'b' });
	await expect(page.getByTestId('comparisons-chosen').getByTestId('comparison-row')).toHaveCount(1);
	await expect(row(asked)).toHaveAttribute('data-kind', 'chosen');
	// A change of the dataset outside a run: the page reads the nodes one time for it.
	await expect.poll(() => nodeReads).toBe(read + 1);
	// The row opens the comparison.
	await row('c1').getByRole('link', { name: 'Open' }).click();
	await expect(page).toHaveURL(/\?id=c1$/);
	await expect(comparison).toHaveAttribute('data-id', 'c1');

	// What the server does not have: the page says so.
	await page.goto(`/compare/${name}?id=c99`);
	await expect(page.getByTestId('no-comparison')).toBeVisible();
	await page.goto('/compare/no-such-project');
	await expect(page.getByTestId('no-project')).toBeVisible();
	await request.delete(`/api/datasets/${name}/files`, { headers: api.headers });
});

test('a project with no two labels of one image has nothing to compare, until a run makes them', async ({ page, request }) => {
	// The demo as it is: one label on each image.
	const name = 'compare-one-label';
	const api = await demo(request, name);
	await finishRun(api, name);
	await page.goto(`/compare/${name}`);
	await expect(page.getByTestId('nothing-to-compare')).toBeVisible();
	await expect(page.getByTestId('new-comparison')).toHaveCount(0);
	await expect(page.getByTestId('comparisons-none')).toBeVisible();

	// A run makes two more labels: when it ends, the page has them, with no reload.
	await runTrials(api, name);
	const form = page.getByTestId('new-comparison');
	await expect(form).toBeVisible();
	await expect(page.getByTestId('nothing-to-compare')).toHaveCount(0);
	await form.getByTestId('new-comparison-image').selectOption(IMAGE);
	const labels = form.getByTestId('new-comparison-a').locator('option:not([value=""])');
	await expect(labels).toHaveText(['nuclei', 'trial_a', 'trial_b']);

	// A label is deleted, in less time than the server takes to say that the dataset
	// is busy: the form has it no more.
	const gone = (await api.get(`/datasets/${name}/nodes`)).find((node) => node.path === `${IMAGE}/labels/trial_b`);
	await api.post(`/datasets/${name}/delete`, { nodes: [{ path: gone.path, id: gone.id }] });
	await expect(labels).toHaveText(['nuclei', 'trial_a']);
});
