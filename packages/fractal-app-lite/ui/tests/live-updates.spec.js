// Lighter live updates (step S4 of the plan of the centre pane): during a run, the
// jobs that it applies no longer each make the page read the preview, unless the
// centre shows the plan. The page reads it when the centre comes to the plan, and
// when the run ends: the views say the next run as it is then.
import { test, expect } from '@playwright/test';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { demo, openProject, openStep, openWorkflow, expectRun, outlineRow, stateIn } from './helpers.js';

const home = process.env.FRACTAL_LITE_UI_HOME;
const slow = (on) => (on ? writeFileSync(join(home, 'slow'), '') : rmSync(join(home, 'slow'), { force: true }));

test.afterEach(() => slow(false));

test('a run reads the preview when the centre shows the plan, and at its end', async ({ page, request }) => {
	const api = await demo(request, 'lighter', { columns: 2, fields: 2 });
	await openProject(page, 'lighter');
	const editor = await openStep(page, 'Segment nuclei');
	await expectRun(page, 'ready');
	let previews = 0;
	page.on('request', (one) => {
		if (one.method() === 'POST' && one.url().endsWith('/preview')) previews++;
	});

	// A run that another starts: the centre keeps the step. Its jobs end one after the
	// other, and the page reads the nodes, but not the preview.
	slow(true);
	const { run } = await api.post('/datasets/lighter/runs');
	const done = async () => (await api.get(`/runs/${run}`)).jobs.filter((one) => one.state === 'done').length;
	await expect.poll(done, { timeout: 30_000 }).toBeGreaterThanOrEqual(2);
	await page.waitForTimeout(3000);
	expect(previews).toBe(0);
	await expect(editor).toBeVisible();

	// The plan comes to the centre: the page reads the preview then.
	await openWorkflow(page);
	await expect.poll(() => previews).toBeGreaterThanOrEqual(1);
	await expect(page.getByTestId('plan')).toBeVisible();
	await openStep(page, 'Segment nuclei');
	const during = previews;

	// The end of the run: the page reads the preview, and the views say that nothing
	// is left to run.
	slow(false);
	await expect.poll(async () => (await api.get(`/runs/${run}`)).state, { timeout: 60_000 }).toBe('complete');
	await expectRun(page, 'nothing');
	expect(previews).toBeGreaterThan(during);
	await expect(stateIn(outlineRow(page, 'Segment nuclei'), 'torun')).toHaveCount(0);
});
