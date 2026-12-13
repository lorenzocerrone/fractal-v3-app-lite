// The workflow as a graph: each edge says what it carries and what is wrong with
// it, lights its lineage, and opens the node argument that it feeds.
import { test, expect } from '@playwright/test';
import { readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { demo, finishRun, openProject, openWorkflow, show } from './helpers.js';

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
	await openWorkflow(page);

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

	// A card takes the focus, and Enter puts its step in the editor; the title of the
	// outline brings the workflow back.
	await box('segment').focus();
	await page.keyboard.press('Enter');
	await expect(page).toHaveURL(/\?step=segment$/);
	await expect(page.getByTestId('centre')).toHaveAttribute('data-show', 'step');
	await openWorkflow(page);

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
	await openWorkflow(page);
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
	await openWorkflow(page);
	const box = (step) => page.locator(`[data-testid="dag-node"][data-step="${step}"]`);
	await expect(page.getByTestId('dag-legend').locator('[data-key="next"]')).toBeVisible();
	// The place of a card: the same before, during and after the run, whose cards
	// say one thing each. (That the layout reads the shape only is a unit test.)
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

test('after a run with failures, a card says its failed jobs with the rest, cut nowhere', async ({ page, request }) => {
	const name = 'graph-failed';
	const api = await demo(request, name, { fields: 2 });
	// The raw file of one field goes: its job of convert fails, and the jobs after
	// it are blocked.
	const raw = (await api.get(`/datasets/${name}/workflow`)).scans[0].parameters.raw_path;
	rmSync(join(raw, readdirSync(raw).find((file) => file.endsWith('.npy'))));
	const { run } = await api.post(`/datasets/${name}/runs`);
	await expect.poll(async () => (await api.get(`/runs/${run}`)).state, { timeout: 120_000 }).not.toBe('active');
	await openProject(page, name);
	await openWorkflow(page);
	const convert = page.locator('[data-testid="dag-node"][data-step="convert"]');
	const failed = convert.getByTestId('dag-failed');
	await expect(failed).toHaveAttribute('data-count', '1');
	await expect(convert.locator('[data-state="exists"]')).toHaveAttribute('data-count', /^[1-9]\d*$/);
	await failed.scrollIntoViewIfNeeded();
	await expect(failed).toBeInViewport();
	// Each line of the state is whole, inside its card.
	const cut = await page.locator('[data-testid="dag-node"]').evaluateAll((cards) =>
		cards.flatMap((card) => {
			const box = card.getBoundingClientRect();
			return [...card.querySelector('.state').children]
				.filter((line) => {
					const at = line.getBoundingClientRect();
					return line.scrollWidth > line.clientWidth || at.bottom > box.bottom + 0.5 || at.right > box.right + 0.5;
				})
				.map((line) => `${card.dataset.step}: ${line.textContent}`);
		})
	);
	expect(cut).toEqual([]);
});

test('the graph of the centre goes left to right, and the centre does not scroll around it', async ({ page, request }) => {
	const name = 'graph-right';
	const api = await demo(request, name, { columns: 3, fields: 2 });
	await finishRun(api, name);
	await page.setViewportSize({ width: 1800, height: 800 });
	await openProject(page, name);
	const centre = page.getByTestId('centre');
	const box = (step) => page.locator(`[data-testid="dag-node"][data-step="${step}"]`).boundingBox();
	// The scan, then convert at its right; an edge leaves from the right side of a card
	// and its end is on the left side of the next.
	const right = async (graph) => {
		await expect(graph.locator('[data-direction]')).toHaveAttribute('data-direction', 'right');
		const [scan, convert] = [await box('convert_init'), await box('convert')];
		expect(convert.x).toBeGreaterThanOrEqual(scan.x + scan.width);
		const end = await graph.locator('[data-edge="convert_init>convert"]').getByTestId('dag-end').boundingBox();
		expect(end.x + end.width).toBeLessThanOrEqual(convert.x + 1);
		expect(end.x).toBeGreaterThan(scan.x + scan.width);
		expect(end.y).toBeGreaterThanOrEqual(convert.y);
		expect(end.y + end.height).toBeLessThanOrEqual(convert.y + convert.height);
	};
	// The centre takes the height of its pane and does not scroll; the step editor
	// keeps its width, and a graph does not.
	const still = async () => {
		const pane = await centre.evaluate((editor) => {
			const pane = editor.parentElement;
			return { scroll: pane.scrollHeight - pane.clientHeight, width: editor.clientWidth, room: pane.clientWidth };
		});
		expect(pane.scroll).toBeLessThanOrEqual(0);
		expect(pane.width).toBe(pane.room);
		expect(pane.width).toBeGreaterThan(920);
	};
	await openWorkflow(page);
	await right(page.getByTestId('workflow-graph'));
	await still();
	await show(page, 'run');
	await right(page.getByTestId('run-graph'));
	await still();
	// What is under the graph scrolls in its own box, and the legend stays in view.
	await expect(page.getByTestId('dag-legend')).toBeInViewport();
	await page.getByTestId('run-below').evaluate((below) => (below.scrollTop = below.scrollHeight));
	await expect(page.getByTestId('dag-legend')).toBeInViewport();
	const step = await centre.evaluate((editor) => editor.clientWidth);
	await page.locator('[data-testid="outline-row"][data-step="convert"]').click();
	await expect(centre).toHaveAttribute('data-show', 'step');
	expect(await centre.evaluate((editor) => editor.clientWidth)).toBeLessThan(step);

	// On a laptop the window of the graph holds its whole height, and the centre does
	// not scroll: the box under the graph gives way first. Under their floors, it does.
	const whole = async (graph) => {
		const [room, height] = await graph
			.getByTestId('dag-window')
			.evaluate((window) => [window.clientHeight, window.querySelector('[data-direction]').offsetHeight]);
		expect(room).toBeGreaterThanOrEqual(height);
	};
	const flat = async () =>
		expect(await centre.evaluate((editor) => editor.parentElement.scrollHeight - editor.parentElement.clientHeight)).toBeLessThanOrEqual(0);
	await page.setViewportSize({ width: 1280, height: 720 });
	await openWorkflow(page);
	await whole(page.getByTestId('workflow-graph'));
	await flat();
	await page.setViewportSize({ width: 1100, height: 700 });
	await show(page, 'run');
	await whole(page.getByTestId('run-graph'));
	await flat();
});
