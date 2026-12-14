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
	// petrol of what runs, and so does the legend.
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
	// The workflow view and the run view each keep their own place: a zoom in one
	// does not open the other zoomed.
	const zoomOf = (graph) => graph.getByTestId('dag-window').getAttribute('data-zoom').then(Number);
	const before = await zoomOf(page.getByTestId('workflow-graph'));
	await page.getByTestId('workflow-graph').getByTestId('dag-zoom-in').click();
	await show(page, 'run');
	await right(page.getByTestId('run-graph'));
	await still();
	expect(await zoomOf(page.getByTestId('run-graph'))).toBeCloseTo(before, 5);
	// A run says no count of the steps that run again: it is not of the next run.
	await expect(page.getByTestId('run-graph').getByTestId('dag-hint')).toHaveCount(0);
	await openWorkflow(page);
	expect(await zoomOf(page.getByTestId('workflow-graph'))).toBeCloseTo(before * 1.25, 5);
	await page.getByTestId('workflow-graph').getByTestId('dag-fit').click();
	await show(page, 'run');
	// What is under the graph scrolls in its own box, and the legend stays in view.
	await expect(page.getByTestId('dag-legend')).toBeInViewport();
	await page.getByTestId('run-below').evaluate((below) => (below.scrollTop = below.scrollHeight));
	await expect(page.getByTestId('dag-legend')).toBeInViewport();
	const step = await centre.evaluate((editor) => editor.clientWidth);
	await page.locator('[data-testid="outline-row"][data-step="convert"]').click();
	await expect(centre).toHaveAttribute('data-show', 'step');
	expect(await centre.evaluate((editor) => editor.clientWidth)).toBeLessThan(step);

	// On a laptop the window of the graph holds the whole graph, fitted (nothing runs
	// again), and the centre does not scroll: the box under the graph gives way first.
	// Under their floors, it does.
	const whole = async (graph) => {
		const out = await graph.getByTestId('dag-window').evaluate((window) => {
			const room = window.getBoundingClientRect();
			return [...window.querySelectorAll('[data-testid="dag-node"]')]
				.map((card) => [card.dataset.step, card.getBoundingClientRect()])
				.filter(([, box]) => box.left < room.left || box.right > room.right || box.top < room.top || box.bottom > room.bottom)
				.map(([step]) => step);
		});
		expect(out).toEqual([]);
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

test('the graph moves and zooms in its window: the controls, the keys, the wheel, a drag, and the names', async ({ page, request }) => {
	const name = 'graph-zoom';
	await demo(request, name, { columns: 3, fields: 2 });
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await page.setViewportSize({ width: 1280, height: 720 });
	await openProject(page, name);
	const view = await openWorkflow(page);
	const window = view.getByTestId('dag-window');
	const graph = window.locator('[data-direction]');
	const zoom = async () => Number(await window.getAttribute('data-zoom'));
	const card = (step) => view.locator(`[data-testid="dag-node"][data-step="${step}"]`);
	const inside = async (step) => {
		const [room, box] = [await window.boundingBox(), await card(step).boundingBox()];
		return box.x >= room.x && box.x + box.width <= room.x + room.width && box.y >= room.y && box.y + box.height <= room.y + room.height;
	};

	// It opens fitted: the names read (70% or more), and no name is under 11 px.
	const steps = ['convert_init', 'convert', 'segment', 'measure', 'well_table'];
	await expect.poll(async () => (await Promise.all(steps.map(inside))).every(Boolean)).toBe(true);
	const fitted = await zoom();
	expect(fitted).toBeGreaterThanOrEqual(0.7);
	expect(fitted).toBeLessThanOrEqual(1);
	await expect(window).toHaveAttribute('data-names', 'all');
	const smallest = await window.evaluate((element, k) =>
		Math.min(...[...element.querySelectorAll('.name')].map((name) => parseFloat(getComputedStyle(name).fontSize) * k)), fitted);
	expect(smallest).toBeGreaterThanOrEqual(11 - 0.01);
	// The hint says how many steps run again. The small map shows only while a part
	// of the graph is out of the window: not when it is fitted.
	const hint = window.getByTestId('dag-hint');
	const runsNext = await view.locator('[data-testid="dag-node"].next').count();
	await expect(hint).toHaveAttribute('data-count', String(runsNext));
	await expect(hint).toHaveText(`${runsNext} of 4 steps run again`);
	const map = window.getByTestId('dag-map');
	await expect(map).toHaveCount(0);
	// With reduced motion, a move does not glide.
	expect(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches)).toBe(true);

	// The controls have names, and zoom.
	const controls = view.getByTestId('dag-controls');
	// The controls are the first stops of the keyboard in the window, before the
	// edges and the cards.
	expect(await window.evaluate((element) => element.querySelector('button:not(:disabled), [tabindex="0"]').dataset.testid)).toBe('dag-zoom-out');
	await view.locator('[data-testid="dag-edge"]').first().focus();
	await page.keyboard.press('Shift+Tab');
	await expect(controls.getByTestId('dag-full')).toBeFocused();
	await expect(controls.getByRole('button', { name: 'Zoom in' })).toBeVisible();
	await expect(controls.getByRole('button', { name: 'Zoom out' })).toBeVisible();
	await controls.getByTestId('dag-zoom-in').click();
	expect(await zoom()).toBeCloseTo(fitted * 1.25, 5);
	expect(await graph.evaluate((element) => parseFloat(getComputedStyle(element).transitionDuration))).toBeLessThan(0.001);
	await expect(controls.getByTestId('dag-zoom')).toHaveText(`${Math.round(fitted * 125)}%`);
	await controls.getByTestId('dag-full').click();
	expect(await zoom()).toBe(1);
	// At 100% the map shows the whole graph, the steps that run again in petrol, and the
	// window on it, a part of it; a screen reader skips it.
	await expect(map).toHaveAttribute('aria-hidden', 'true');
	await expect(map.locator('rect.next')).toHaveCount(runsNext);
	const [svg, seen] = [await map.locator('svg').boundingBox(), await map.getByTestId('dag-map-window').boundingBox()];
	expect(seen.width).toBeLessThan(svg.width - 1);
	expect(seen.x).toBeGreaterThan(svg.x);
	// A click on the part of a card that the window shows opens its step: the graph
	// does not move it from under the pointer.
	const cut = await window.evaluate((element) => {
		const room = element.getBoundingClientRect();
		for (const one of element.querySelectorAll('[data-testid="dag-node"]')) {
			const box = one.getBoundingClientRect();
			const left = Math.max(box.left, room.left);
			const right = Math.min(box.right, room.right);
			if ((box.left < room.left || box.right > room.right) && right - left > 20)
				return { step: one.dataset.step, x: (left + right) / 2, y: box.top + box.height / 2 };
		}
		return null;
	});
	expect(cut).not.toBeNull();
	await page.mouse.click(cut.x, cut.y, { delay: 120 });
	await expect(page).toHaveURL(new RegExp(`\\?step=${cut.step}$`));
	await openWorkflow(page);
	expect(await zoom()).toBe(1);
	await controls.getByTestId('dag-fit').click();
	expect(await zoom()).toBeCloseTo(fitted, 5);
	await expect(map).toHaveCount(0);

	// Not the colour alone: a step that runs again has a thick edge and a mark in its
	// corner. An edge says its kind in its name.
	const next = view.locator('[data-testid="dag-node"].next').first();
	await expect(next).toBeVisible();
	const marks = await next.evaluate((element) => [parseFloat(getComputedStyle(element).borderTopWidth), getComputedStyle(element, '::after').content]);
	expect(marks[0]).toBeGreaterThanOrEqual(3);
	expect(marks[1]).not.toBe('none');
	await expect(view.locator('[data-edge="convert>segment"]')).toHaveAttribute('aria-label', /main input/);

	// The keyboard: each step takes the focus as before; + − 0 zoom; the arrows go
	// along the edges, and the graph moves to the step in focus.
	await card('convert').focus();
	await page.keyboard.press('+');
	expect(await zoom()).toBeCloseTo(fitted * 1.25, 5);
	await page.keyboard.press('0');
	expect(await zoom()).toBe(1);
	await page.keyboard.press('+');
	await page.keyboard.press('+');
	expect(await zoom()).toBeCloseTo(1.5625, 5);
	await page.keyboard.press('ArrowLeft');
	await expect(card('convert_init')).toBeFocused();
	await expect.poll(() => inside('convert_init')).toBe(true);
	let step = 'convert_init';
	for (let hop = 0; hop < 4 && step !== 'well_table'; hop++) {
		await page.keyboard.press('ArrowRight');
		step = await page.evaluate(() => document.activeElement.dataset.step);
		await expect.poll(() => inside(step)).toBe(true);
	}
	await page.keyboard.press('ArrowLeft');
	expect(await page.evaluate(() => document.activeElement.dataset.step)).not.toBe(step);
	await page.keyboard.press('-');
	expect(await zoom()).toBeCloseTo(1.25, 5);
	// Enter still opens the step.
	await page.keyboard.press('Enter');
	await expect(page.getByTestId('centre')).toHaveAttribute('data-show', 'step');

	// The window keeps its place and its zoom for the workflow.
	await openWorkflow(page);
	expect(await zoom()).toBeCloseTo(1.25, 5);

	// A mouse wheel zooms at the pointer: the point under it stays. The place of the
	// graph is read from its transform, which a glide does not hold back.
	const placeOf = () =>
		graph.evaluate((element) => {
			const [tx, ty, k] = element.style.transform.match(/-?[\d.]+/g).map(Number);
			return { tx, ty, k };
		});
	await controls.getByTestId('dag-fit').click();
	await expect.poll(zoom).toBeCloseTo(fitted, 5);
	const room = await window.boundingBox();
	const box = await card('segment').boundingBox();
	const before = await placeOf();
	// The pointer on a whole pixel: the event of a wheel may carry its place rounded.
	const [x, y] = [Math.round(box.x + 30), Math.round(box.y + 20)];
	const [px, py] = [x - room.x, y - room.y];
	await page.mouse.move(x, y);
	await page.mouse.wheel(0, 120);
	await expect.poll(zoom).toBeLessThan(fitted);
	const after = await placeOf();
	expect(after.tx + ((px - before.tx) / before.k) * after.k).toBeCloseTo(px, 1);
	expect(after.ty + ((py - before.ty) / before.k) * after.k).toBeCloseTo(py, 1);
	// Two fingers on a trackpad move the graph; a pinch zooms.
	const wheel = (init) =>
		window.evaluate((element, init) => element.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, ...init })), {
			clientX: room.x + room.width / 2,
			clientY: room.y + room.height / 2,
			...init
		});
	await wheel({ deltaX: 6, deltaY: 4 });
	await expect.poll(async () => (await placeOf()).tx).toBeCloseTo(after.tx - 6, 1);
	expect(await placeOf()).toEqual({ k: after.k, tx: expect.closeTo(after.tx - 6, 1), ty: expect.closeTo(after.ty - 4, 1) });
	await wheel({ deltaY: -10, ctrlKey: true });
	await expect.poll(zoom).toBeGreaterThan(after.k);

	// A drag of the background moves the graph.
	await controls.getByTestId('dag-fit').click();
	await expect.poll(zoom).toBeCloseTo(fitted, 5);
	const start = await placeOf();
	await page.mouse.move(room.x + room.width - 6, room.y + room.height - 6);
	await page.mouse.down();
	await page.mouse.move(room.x + room.width - 46, room.y + room.height - 26, { steps: 4 });
	await page.mouse.up();
	await expect.poll(async () => (await placeOf()).tx).toBeCloseTo(start.tx - 40, 1);
	expect((await placeOf()).ty).toBeCloseTo(start.ty - 20, 1);

	// Under the zoom where names read, the names go but for the steps that run again
	// and the step under the pointer, which have theirs beside the card at 11 px.
	await controls.getByTestId('dag-fit').click();
	while ((await zoom()) >= 0.7) await controls.getByTestId('dag-zoom-out').click();
	await expect(window).toHaveAttribute('data-names', 'some');
	await expect(hint).toHaveText('Names are dropped below 70%');
	const runsAgain = await view.locator('[data-testid="dag-node"].next').evaluateAll((cards) => cards.map((one) => one.dataset.step));
	const tags = window.getByTestId('dag-name');
	expect(await tags.evaluateAll((all) => all.map((one) => one.dataset.step))).toEqual(runsAgain);
	expect(await tags.first().evaluate((tag) => parseFloat(getComputedStyle(tag).fontSize))).toBeGreaterThanOrEqual(11);
	// A kept name ends before the next rank (a card and its channel, 118 + 28 px).
	const k = await zoom();
	for (const width of await tags.evaluateAll((all) => all.map((one) => one.getBoundingClientRect().width))) expect(width).toBeLessThanOrEqual(146 * k);
	await card('well_table').hover();
	await expect(window.locator('[data-testid="dag-name"][data-step="well_table"]')).toBeVisible();
});

test('a graph whose names would not read when fitted opens at 100% on the steps that run again', async ({ page, request }) => {
	const name = 'graph-open';
	await demo(request, name, { columns: 3, fields: 2 });
	await page.setViewportSize({ width: 1100, height: 700 });
	await openProject(page, name);
	const view = await openWorkflow(page);
	const window = view.getByTestId('dag-window');
	await expect(window).toHaveAttribute('data-zoom', '1');
	const next = view.locator('[data-testid="dag-node"].next');
	await expect(next).not.toHaveCount(0);
	const [room, box] = [await window.boundingBox(), await next.first().boundingBox()];
	expect(box.x).toBeGreaterThanOrEqual(room.x);
	expect(box.x + box.width).toBeLessThanOrEqual(room.x + room.width);
	// "Fit all" shows the whole graph, under the zoom where names read: the names go
	// but for the steps that run again.
	await view.getByTestId('dag-fit').click();
	await expect(window).toHaveAttribute('data-names', 'some');
	await expect(window.getByTestId('dag-name')).toHaveCount(await next.count());
});
