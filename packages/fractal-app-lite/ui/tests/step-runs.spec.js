// The step editor says its runs (step 8 of the plan of the centre pane): a strip of
// facts under the title with the last run and the next run as links, the description
// of a parameter and of the task as a tooltip, "Run N used X" beside a parameter that
// differs from the last run of the step, "Run N · uses X" and "Edits · next run"
// while a run goes on, a time beside the count of jobs, and an example output,
// folded by default.
import { test, expect } from '@playwright/test';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { demo, finishRun, openProject, openStep, runButton } from './helpers.js';

// `slow`: each example task waits two seconds (`playwright.config.js`).
const slow = (on) => {
	const file = join(process.env.FRACTAL_LITE_UI_HOME, 'slow');
	if (on) writeFileSync(file, '');
	else rmSync(file, { force: true });
};
test.afterEach(() => slow(false));

const centre = (page) => page.getByTestId('centre');
const used = (editor, name) => editor.locator(`[data-testid="param-used"][data-name="${name}"]`);

/** A demo project whose first run segmented with a threshold of 0.4, and whose
 * workflow has 0.3 now. */
async function ranThenChanged(request, name) {
	const api = await demo(request, name);
	const threshold = async (value) => {
		const workflow = await api.get(`/datasets/${name}/workflow`);
		workflow.steps.find((step) => step.id === 'segment').parameters.threshold = value;
		await api.put(`/datasets/${name}/workflow`, workflow);
	};
	await threshold(0.4);
	const run = await finishRun(api, name);
	await threshold(0.3);
	return { api, run };
}

test('the strip of a step: its last run opens the run, its next run the plan', async ({ page, request }) => {
	const name = 'step-runs-strip';
	const { run } = await ranThenChanged(request, name);
	await openProject(page, name);
	const editor = await openStep(page, 'Segment nuclei');
	const facts = editor.getByTestId('step-facts');

	const last = facts.getByTestId('fact-last');
	await expect(last).toHaveAttribute('data-run', run);
	await expect(last).toHaveAttribute('data-number', '1');
	const next = facts.getByTestId('fact-next');
	await expect(next).toHaveAttribute('data-jobs', /^[1-9]\d*$/);
	// The jobs of the next run and of the step have a time, from the last run.
	await expect(next).toHaveAttribute('data-seconds', /^\d+$/);
	await expect(editor.getByTestId('primary-time')).toHaveAttribute('data-seconds', /^\d+$/);
	await expect(facts.getByTestId('fact-inputs')).toHaveAttribute('data-count', /^[1-9]\d*$/);
	await expect(facts.locator('[data-testid="fact-now"], [data-testid="fact-edits"]')).toHaveCount(0);

	// The last run: the run in the centre, and Back to the step.
	await last.click();
	await expect(centre(page)).toHaveAttribute('data-show', 'run');
	await expect(page.getByTestId('run-detail')).toBeVisible();
	await page.goBack();
	await expect(centre(page)).toHaveAttribute('data-show', 'step');
	// The next run: the workflow, with the plan.
	await editor.getByTestId('fact-next').click();
	await expect(centre(page)).toHaveAttribute('data-show', 'workflow');
	await expect(page.getByTestId('plan')).toBeVisible();
});

test('"Run 1 used 0.4" beside a parameter that differs from the last run, and only then', async ({ page, request }) => {
	const name = 'step-runs-used';
	await ranThenChanged(request, name);
	await openProject(page, name);
	const editor = await openStep(page, 'Segment nuclei');

	await expect(used(editor, 'threshold')).toHaveAttribute('data-kind', 'used');
	await expect(used(editor, 'threshold')).toHaveAttribute('data-run', '1');
	await expect(used(editor, 'threshold')).toHaveAttribute('data-value', '0.4');
	await expect(used(editor, 'min_size')).toHaveCount(0);
	await expect(editor.getByTestId('param-used')).toHaveCount(1);
	// A reader of the screen hears the note with the field.
	const note = await used(editor, 'threshold').getAttribute('id');
	await expect(editor.locator('#p-threshold')).toHaveAttribute('aria-describedby', note ?? '');

	// The value of the run again: no note. Another one: the note again.
	await editor.locator('#p-threshold').fill('0.4');
	await editor.locator('#p-threshold').blur();
	await expect(editor.getByTestId('param-used')).toHaveCount(0);
	await editor.locator('#p-min_size').fill('3');
	await editor.locator('#p-min_size').blur();
	await expect(used(editor, 'min_size')).toHaveAttribute('data-run', '1');
	// The run held no value for it: the default of the task.
	await expect(used(editor, 'min_size')).not.toHaveAttribute('data-value');
	// Nothing to take back beside it.
	await expect(editor.locator('[data-testid="param"][data-name="min_size"]').getByRole('button')).toHaveCount(1);
	await expect(editor.locator('[data-testid="param-reset"][data-name="min_size"]')).toBeVisible();
});

/** The parameters of the segment task of the demo, with a description each: the
 * page reads them, the server does not. */
const described = (page) =>
	page.route('**/api/packages', async (route) => {
		const response = await route.fetch();
		const packages = await response.json();
		for (const one of packages) {
			for (const task of one.tasks || []) {
				if (task.name !== 'segment') continue;
				for (const [key, property] of Object.entries(task.parameters.properties)) property.description = `What ${key} does.`;
			}
		}
		await route.fulfill({ response, json: packages });
	});

test('the description of a parameter and of the task is a tooltip: the pointer, a click, the keys', async ({ page, request }) => {
	const name = 'step-runs-about';
	await demo(request, name);
	await described(page);
	await openProject(page, name);
	const editor = await openStep(page, 'Segment nuclei');
	const about = editor.locator('[data-testid="about"][data-name="threshold"]');
	const text = editor.locator('[data-testid="about-text"][data-name="threshold"]');

	// Nothing under the field: the text shows under the pointer only.
	await expect(text).toHaveCount(0);
	await about.hover();
	await expect(text).toBeVisible();
	await expect(about).toHaveAttribute('aria-describedby', (await text.getAttribute('id')) ?? '');
	// The pointer goes from the "i" to the text: the text stays.
	await text.hover();
	await expect(text).toBeVisible();
	await page.mouse.move(0, 0);
	await expect(text).toHaveCount(0);

	// A click keeps it, a second click or a click elsewhere puts it away.
	await about.click();
	await page.mouse.move(0, 0);
	await expect(text).toBeVisible();
	await expect(about).toHaveAttribute('aria-expanded', 'true');
	await about.click();
	await page.mouse.move(0, 0);
	await expect(text).toHaveCount(0);
	await about.click();
	await page.mouse.move(0, 0);
	await editor.getByTestId('step-facts').click({ position: { x: 2, y: 2 } });
	await expect(text).toHaveCount(0);

	// The keys: Tab reaches it from the name, Enter opens it, Escape closes it.
	await editor.locator('#p-label_name').focus();
	await page.keyboard.press('Shift+Tab');
	await expect(editor.locator('[data-testid="about"][data-name="label_name"]')).toBeFocused();
	await about.focus();
	await page.keyboard.press('Enter');
	await expect(text).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(text).toHaveCount(0);
	await expect(about).toBeFocused();

	// The task: its description is a tooltip beside its name.
	const task = editor.getByTestId('task-card').getByTestId('about');
	await task.hover();
	await expect(editor.getByTestId('task-card').getByTestId('about-text')).toBeVisible();
});

test('while a run goes on: "Now", "Edits · next run", and the value that the run uses', async ({ page, request }) => {
	const name = 'step-runs-active';
	const { api } = await ranThenChanged(request, name);
	await openProject(page, name);
	const editor = await openStep(page, 'Segment nuclei');
	await expect(used(editor, 'threshold')).toHaveAttribute('data-kind', 'used');

	slow(true);
	await runButton(page).click();
	// The run of the person takes the centre: the step comes back by its row.
	await expect(centre(page)).toHaveAttribute('data-show', 'run');
	await openStep(page, 'Segment nuclei');
	const facts = editor.getByTestId('step-facts');
	await expect(facts.getByTestId('fact-now')).toBeVisible();
	await expect(facts.getByTestId('fact-edits')).toBeVisible();
	await expect(facts.getByTestId('fact-last')).toHaveCount(0);
	// Run 2 uses 0.3, which the draft has: it differs from run 1.
	await expect(used(editor, 'threshold')).toHaveAttribute('data-kind', 'uses');
	await expect(used(editor, 'threshold')).toHaveAttribute('data-run', '2');
	await expect(used(editor, 'threshold')).toHaveAttribute('data-value', '0.3');
	// An edit during the run: the run keeps the value that it started with.
	await editor.locator('#p-threshold').fill('0.25');
	await editor.locator('#p-threshold').blur();
	await expect(used(editor, 'threshold')).toHaveAttribute('data-value', '0.3');

	// "Now" opens the run; at its end the last run is run 2.
	await facts.getByTestId('fact-now').click();
	await expect(centre(page)).toHaveAttribute('data-show', 'run');
	slow(false);
	const runs = await api.get(`/datasets/${name}/runs`);
	await expect.poll(async () => (await api.get(`/runs/${runs[0].run}`)).state, { timeout: 120_000 }).toBe('complete');
	await openStep(page, 'Segment nuclei');
	await expect(facts.getByTestId('fact-last')).toHaveAttribute('data-number', '2');
	await expect(used(editor, 'threshold')).toHaveAttribute('data-kind', 'used');
	await expect(used(editor, 'threshold')).toHaveAttribute('data-value', '0.3');
});

test('the example output: folded at first, then one output of the step that exists, and another', async ({ page, request }) => {
	const name = 'step-runs-example';
	const api = await demo(request, name, { rows: 'A', columns: 2, fields: 1 });
	await openProject(page, name);
	let editor = await openStep(page, 'Segment nuclei');
	const section = editor.getByTestId('section-example');
	const head = section.getByRole('button', { expanded: false });

	// Folded by default; open with no run, it says that nothing exists yet.
	await expect(head).toBeVisible();
	await expect(editor.getByTestId('example-output')).toHaveCount(0);
	await head.click();
	await expect(editor.getByTestId('example-output')).toHaveAttribute('data-count', '0');
	await expect(editor.getByTestId('preview')).toHaveCount(0);

	// After a run: a label of the step, its picture, and the run that made it.
	await finishRun(api, name);
	await page.reload();
	editor = await openStep(page, 'Segment nuclei');
	const example = editor.getByTestId('example-output');
	await expect(example).toHaveAttribute('data-key', /\/labels\/nuclei\|$/);
	await expect(example.getByTestId('preview')).toHaveAttribute('data-state', 'shown');
	await expect(example.getByTestId('example-run')).toHaveAttribute('data-number', '1');
	await expect(example.getByTestId('example-viewer')).toBeVisible();

	// Another output of the step.
	const first = await example.getAttribute('data-key');
	const another = example.getByTestId('example-another');
	const other = await another.locator('option:not([disabled])').first().getAttribute('value');
	await another.selectOption(other);
	await expect(example).toHaveAttribute('data-key', other);
	expect(other).not.toBe(first);

	// Its path opens the node in the centre.
	await example.getByTestId('example-node').click();
	await expect(centre(page)).toHaveAttribute('data-show', 'node');

	// Folded again, it stays folded.
	await page.goBack();
	await editor.getByTestId('section-example').getByRole('button', { expanded: true }).click();
	await expect(editor.getByTestId('example-output')).toHaveCount(0);
});
