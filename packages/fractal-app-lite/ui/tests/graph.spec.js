// The workflow as a graph: each edge says what it carries and what is wrong with
// it, lights its lineage, and opens the node argument that it feeds.
import { test, expect } from '@playwright/test';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { demo, openProject } from './helpers.js';

// `slow`: each example task waits two seconds (`playwright.config.js`).
const slow = (on) => {
	const file = join(process.env.FRACTAL_LITE_UI_HOME, 'slow');
	if (on) writeFileSync(file, '');
	else rmSync(file, { force: true });
};

test.afterEach(() => slow(false));

const edge = (page, from, to) => page.locator(`[data-edge="${from}>${to}"]`);

test('the edges of the graph: their type, their argument, their problems, and a click to the argument', async ({
	page,
	request
}) => {
	const name = 'graph';
	await demo(request, name);
	await openProject(page, name);
	// The count "to run" of a step in the outline is in the colour of new nodes.
	const toRun = page.locator('[data-testid="outline-row"][data-step="convert"] [data-state="torun"]');
	await expect(toRun).toBeVisible();
	const colours = await toRun.evaluate((chip) => {
		const probe = document.createElement('span');
		probe.style.color = 'var(--state-new)';
		document.body.append(probe);
		const want = getComputedStyle(probe).color;
		probe.remove();
		return { want, have: getComputedStyle(chip).color };
	});
	expect(colours.have).toBe(colours.want);
	const toRunCount = await toRun.getAttribute('data-count');
	await page.getByTestId('outline-view').locator('[data-value="graph"]').click();

	// The demo reads the image of convert twice, and the label of segment and the
	// table of measure through secondary arguments.
	await expect(page.getByTestId('dag-edge')).toHaveCount(6);
	// Each box is in the colour of what the next run does for its step: nothing has
	// run, so convert runs now and the others wait for it.
	const box = (step) => page.locator(`[data-testid="dag-node"][data-step="${step}"]`);
	await expect(box('convert')).toHaveAttribute('data-state', 'new');
	await expect(box('segment')).toHaveAttribute('data-state', 'queued');
	await expect(edge(page, 'convert', 'measure')).toHaveClass(/t-image/);
	await expect(edge(page, 'convert', 'measure')).toHaveClass(/primary/);
	const label = edge(page, 'segment', 'measure');
	await expect(label).toHaveClass(/t-label/);
	await expect(label).toHaveClass(/secondary/);
	await expect(edge(page, 'measure', 'well_table')).toHaveClass(/t-table/);
	// The end of an edge is the shape of its type: a dot for an image, a ring for a
	// label, a square for a table; a unit of the scan has no such type: the arrowhead.
	const end = (from, to) => edge(page, from, to).getByTestId('dag-end');
	await expect(end('convert', 'measure')).toHaveAttribute('data-shape', 'dot');
	await expect(end('segment', 'measure')).toHaveAttribute('data-shape', 'ring');
	await expect(end('measure', 'well_table')).toHaveAttribute('data-shape', 'square');
	await expect(end('convert_init', 'well_table')).toHaveAttribute('data-shape', 'arrow');

	// A card says what the row of the list says: convert runs next, with its count.
	await expect(box('convert')).toHaveClass(/next/);
	await expect(box('convert').locator('[data-state="torun"]')).toHaveAttribute('data-count', toRunCount);
	await expect(box('segment')).not.toHaveClass(/next/);
	await expect(box('segment').locator('[data-state="queued"]')).toHaveAttribute('data-count', /^[1-9]\d*$/);
	await expect(box('convert_init').locator('[data-state="scanned"]')).toBeVisible();
	// The legend under the graph: the states, the lines, the shapes.
	const legend = page.getByTestId('dag-legend');
	for (const key of ['next', 'exists', 'primary', 'secondary', 'indirect', 'image', 'label', 'table']) {
		await expect(legend.locator(`[data-key="${key}"]`)).toBeVisible();
	}

	// A card takes the focus, and Enter selects it: the dark border of the selected.
	await box('segment').focus();
	await page.keyboard.press('Enter');
	await expect(page).toHaveURL(/\?step=segment$/);
	await expect(box('segment')).toHaveClass(/open/);
	await expect(box('segment')).toHaveAttribute('aria-current', 'true');

	// A hover gives the words of the edge, and dims what is not in its lineage.
	await label.locator('.head').hover();
	const tip = page.getByTestId('dag-tip');
	const link = tip.locator('[data-testid="dag-tip-link"][data-read="segment.label"]');
	await expect(link).toHaveAttribute('data-argument', 'label');
	await expect(link).toHaveAttribute('data-relation', 'derived_from');
	// Each image finds one label: one to one, and no problem on the edge.
	const count = link.getByTestId('dag-tip-count');
	await expect(count).toHaveAttribute('data-one', /^[1-9]\d*$/);
	await expect(count).toHaveAttribute('data-many', '0');
	await expect(count).toHaveAttribute('data-none', '0');
	await expect(link.getByTestId('dag-tip-problem')).toHaveCount(0);
	await expect(label.locator('.badge')).toHaveCount(0);
	await edge(page, 'convert_init', 'well_table').locator('.head').hover();
	await expect(edge(page, 'convert', 'segment')).toHaveClass(/dim/);
	await expect(edge(page, 'convert_init', 'well_table')).not.toHaveClass(/dim/);
	await page.mouse.move(0, 0);
	await expect(tip).toBeHidden();
	await expect(edge(page, 'convert', 'segment')).not.toHaveClass(/dim/);

	// A click opens the argument that the edge feeds, in the editor of its step.
	await label.locator('.head').click();
	await expect(page).toHaveURL(/\?step=measure$/);
	const argument = page.locator('[data-argument="label"][data-of="measure"]');
	await expect(argument).toBeInViewport();

	// A relation that finds nothing: the edge says so with a badge, a warning while
	// the counts are not final (no step has run).
	await page
		.getByTestId('step-editor')
		.locator('select')
		.filter({ has: page.locator('option[value="ancestor_of"]') })
		.selectOption('ancestor_of');
	await expect(label.locator('.badge.warn')).toBeVisible();
	await label.focus();
	await expect(tip.getByTestId('dag-tip-problem')).toHaveAttribute('data-level', 'warn');
	await expect(tip.getByTestId('dag-tip-pending')).toBeVisible();

	// Space presses an edge too.
	await edge(page, 'convert_init', 'well_table').focus();
	await page.keyboard.press(' ');
	await expect(page).toHaveURL(/\?step=well_table$/);
});

test('the graph during a run and after it: done of total, then what exists', async ({ page, request }) => {
	const name = 'graph-run';
	const api = await demo(request, name);
	await openProject(page, name);
	await page.getByTestId('outline-view').locator('[data-value="graph"]').click();
	const box = (step) => page.locator(`[data-testid="dag-node"][data-step="${step}"]`);
	await expect(page.getByTestId('dag-legend').locator('[data-key="next"]')).toBeVisible();
	// The place of a card, which a live update leaves as it is.
	const place = async (step) => box(step).evaluate((card) => `${card.style.left} ${card.style.top}`);
	const before = await place('measure');

	// During a run, a card of the run says the jobs that ended of all of them, in the
	// blue of what runs, and so does the legend.
	slow(true);
	await api.post(`/datasets/${name}/runs`);
	const progress = box('convert').getByTestId('dag-progress');
	await expect(progress).toBeVisible();
	await expect(progress).toHaveText(/^\d+ \/ [1-9]\d*$/);
	await expect(box('convert')).toHaveAttribute('data-total', /^[1-9]\d*$/);
	await expect(box('convert')).toHaveClass(/next/);
	await expect(page.getByTestId('dag-legend').locator('[data-key="running"]')).toBeVisible();
	expect(await place('measure')).toBe(before);

	// After the run: what exists, and nothing runs next.
	slow(false);
	await expect(box('well_table')).toHaveAttribute('data-state', 'exists', { timeout: 120_000 });
	await expect(box('convert').locator('[data-state="exists"]')).toHaveAttribute('data-count', /^[1-9]\d*$/);
	await expect(box('convert').getByTestId('dag-progress')).toHaveCount(0);
	await expect(page.locator('[data-testid="dag-node"].next')).toHaveCount(0);
	await expect(page.getByTestId('dag-legend').locator('[data-key="next"]')).toBeVisible();
	expect(await place('measure')).toBe(before);
});
