// The workflow editor: a rename of a step with its references, a nested condition,
// undo and redo, filters, and a round trip through a file. Each check reads the
// workflow that the server stores.
import { test, expect } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { demo, finishRun, openProject, openStep, openScan, outlineRow, dropFocus } from './helpers.js';

const NAME = 'editor';

const stored = async (request, name = NAME) => (await request.get(`/api/datasets/${name}/workflow`)).json();
const settle = (page) => page.waitForTimeout(700); // one change of the undo, and saved

// The inputs of a step read as sentences: the primary first with its jobs, a
// default as what it gives, a relation in words, what it finds for each job, and
// one real pair of inputs.
test('the bindings of a step', async ({ page, request }) => {
	const api = await demo(request, 'bindings', { rows: 'AB', columns: 1 });
	await openProject(page, 'bindings');

	// The primary says how many jobs, and the default of a secondary says its node.
	const convert = await openStep(page, 'Convert');
	await expect(convert.getByTestId('binding-primary')).toContainText('Runs once per unit from');
	await expect(convert.getByTestId('primary-count')).toHaveAttribute('data-count', '2');
	const well = convert.locator('[data-testid="binding"][data-argument="well"]');
	await expect(well).toHaveAttribute('data-mode', 'default');
	await expect(well.getByTestId('auto')).toHaveText('Auto: the well that holds it');
	await expect(well.getByTestId('relation-count')).toHaveAttribute('data-level', 'ok');
	await expect(well.getByTestId('mode')).toHaveCount(0);
	await well.getByTestId('override').click();
	await expect(well.getByTestId('mode')).toHaveValue('default');
	await well.getByTestId('back-to-auto').click();
	await expect(well.getByTestId('mode')).toHaveCount(0);
	await expect(well.getByTestId('auto')).toBeVisible();
	// No job ran: the example is the first input of the next run.
	await expect(convert.getByTestId('binding-example')).toHaveAttribute('data-kind', 'candidate');

	// A relation in words, and what it gives for each image; no filter in view.
	const measure = await openStep(page, 'Measure');
	const label = measure.locator('[data-testid="binding"][data-argument="label"]');
	await expect(label).toHaveAttribute('data-mode', 'related');
	await expect(label.getByLabel('relation')).toHaveValue('derived_from');
	await expect(label.getByLabel('relation').locator('option:checked')).toHaveText('made from it');
	await expect(label.getByTestId('entry')).toContainText('Segment nuclei · label');
	await expect(label.locator('.where')).toHaveCount(0);
	await expect(label.getByTestId('advanced-filter')).toBeVisible();
	const found = label.getByTestId('relation-count');
	await expect(found).toHaveAttribute('data-level', 'ok');
	await expect(found).toHaveAttribute('data-one', '2');

	// After a run, the example is a job that ran: an image and its label.
	await finishRun(api, 'bindings');
	await page.reload();
	const example = measure.getByTestId('binding-example');
	await expect(example).toHaveAttribute('data-kind', 'job');
	await expect(example).toContainText('labels/nuclei');
	await expect(measure.locator('[data-testid="output"][data-output="table"]')).toHaveAttribute('data-count', '2');

	// A relation that finds no label: a warning, and the example goes.
	await label.getByLabel('relation').selectOption('ancestor_of');
	await expect(found).toHaveAttribute('data-level', 'warn');
	await expect(found).toHaveAttribute('data-none', '2');
	await expect(example).toHaveAttribute('data-kind', 'candidate');
	await expect
		.poll(async () => (await stored(request, 'bindings')).steps[2].secondary.label.related[0].type)
		.toBe('ancestor_of');
	await settle(page);

	// A new threshold: the outputs say the nodes that the next run creates again.
	const segment = await openStep(page, 'Segment nuclei');
	const labels = segment.locator('[data-testid="output"][data-output="label"]');
	await expect(labels).toHaveAttribute('data-again', '0');
	await segment.locator('#p-threshold').fill('0.3');
	await segment.locator('#p-threshold').blur();
	await expect(labels).toHaveAttribute('data-again', '2');
	// The labels are there until the run: the count keeps them.
	await expect(labels).toHaveAttribute('data-count', '2');
	await settle(page);

	// Back to Auto: the step has no override, and the server holds none.
	await openStep(page, 'Convert');
	await convert.locator('[data-testid="binding"][data-argument="well"]').getByTestId('override').click();
	await convert.getByTestId('mode').selectOption('from');
	await expect.poll(async () => (await stored(request, 'bindings')).steps[0].secondary?.well).toEqual({ from: [] });
	await convert.getByTestId('mode').selectOption('default');
	await expect.poll(async () => (await stored(request, 'bindings')).steps[0].secondary?.well).toBeUndefined();
	await expect(convert.locator('[data-testid="binding"][data-argument="well"]').getByTestId('auto')).toBeVisible();
});

test('rename, conditions, undo, filters and a file', async ({ page, request }, info) => {
	await demo(request, NAME, {}, false);
	await openProject(page, NAME);

	// The arrow keys go through the outline, and the editor follows.
	await outlineRow(page, 'Convert').click();
	await page.keyboard.press('ArrowDown');
	await expect(page).toHaveURL(/step=segment/);
	const card = await openStep(page, 'Segment nuclei');

	// The editor of a step is one scroll with parts that fold: its inputs, its
	// parameters, its outputs, and what the task package says, folded at first. The
	// browser keeps what the user folded.
	await expect(card.getByTestId('binding-primary')).toContainText('Runs once per image');
	await expect(card.getByTestId('section-outputs')).toContainText('labels/{label_name}');
	const docs = card.getByTestId('section-docs');
	await expect(docs.getByTestId('task-doc')).toHaveCount(0);
	await docs.getByRole('button', { expanded: false }).click();
	await expect(docs.getByTestId('task-doc')).toContainText('Segment the bright objects of an image.');
	await expect(docs.getByTestId('task-doc').locator('code').first()).toHaveText('threshold');
	const parameters = card.getByTestId('section-parameters');
	await parameters.getByRole('button', { expanded: true }).click();
	await expect(card.locator('#p-threshold')).toHaveCount(0);
	await page.waitForTimeout(400);
	await page.reload();
	await expect(card.getByTestId('task-doc')).toBeVisible();
	await expect(card.locator('#p-threshold')).toHaveCount(0);
	await parameters.getByRole('button', { expanded: false }).click();
	await expect(card.locator('#p-threshold')).toBeVisible();
	await docs.getByRole('button', { expanded: true }).click();

	// A rename of the id: the page lists each reference that changes.
	await card.getByRole('button', { name: 'Rename' }).click();
	await card.getByLabel('new id').fill('nuclei');
	await expect(card.getByTestId('rename')).toContainText('step measure · label · relation 1 · from');
	await card.getByRole('button', { name: 'Rename', exact: true }).click();
	await expect
		.poll(async () => {
			const flow = await stored(request);
			return [flow.steps[1].id, flow.steps[2].secondary.label.related[0].from[0].step];
		})
		.toEqual(['nuclei', 'nuclei']);
	await settle(page);

	// A nested condition: any of two lines, then a group inside. The condition of the
	// input is behind "Advanced filter" while it has none.
	await expect(card.locator('.where')).toHaveCount(0);
	await card.getByTestId('binding-primary').getByTestId('advanced-filter').click();
	const primary = card.locator('.where').first();
	await primary.getByRole('button', { name: '+ any of' }).click();
	await settle(page);
	await primary.getByRole('button', { name: '+ all of' }).click();
	await expect
		.poll(async () => (await stored(request)).steps[1].primary.where)
		.toEqual({
			any: [
				{ type: 'equals', attribute: 'name', value: '' },
				{ type: 'equals', attribute: 'name', value: '' },
				{ all: [{ type: 'equals', attribute: 'name', value: '' }] }
			]
		});
	await settle(page);

	// Undo takes away the inner group, and redo brings it back.
	await page.getByRole('button', { name: 'undo', exact: true }).click();
	await expect.poll(async () => (await stored(request)).steps[1].primary.where.any.length).toBe(2);
	await page.getByRole('button', { name: 'redo', exact: true }).click();
	await expect.poll(async () => (await stored(request)).steps[1].primary.where.any.length).toBe(3);
	// The keyboard does the same, out of a text field.
	await dropFocus(page);
	await page.keyboard.press('ControlOrMeta+z');
	await expect.poll(async () => (await stored(request)).steps[1].primary.where.any.length).toBe(2);
	await page.keyboard.press('ControlOrMeta+Shift+z');
	await expect.poll(async () => (await stored(request)).steps[1].primary.where.any.length).toBe(3);
	await settle(page);

	// A filter, named in the condition, and its rename.
	await page.getByTestId('workflow-filters').click();
	const filters = page.getByTestId('filters');
	await filters.getByRole('button', { name: '+ filter' }).click();
	await filters.getByLabel('name of the filter').fill('bright');
	await filters.getByLabel('name of the filter').press('Enter');
	await primary.getByRole('button', { name: '+ filter bright' }).click();
	await expect.poll(async () => (await stored(request)).steps[1].primary.where.any.length).toBe(3);
	await expect
		.poll(async () => JSON.stringify((await stored(request)).steps[1].primary.where))
		.toContain('{"filter":"bright"}');
	await settle(page);
	await filters.getByLabel('name of the filter').fill('dapi');
	await filters.getByLabel('name of the filter').press('Enter');
	await expect
		.poll(async () => {
			const flow = await stored(request);
			return [Object.keys(flow.filters), JSON.stringify(flow.steps[1].primary.where).includes('"dapi"')];
		})
		.toEqual([['dapi'], true]);
	await settle(page);

	// A step cannot move above a step that it selects from.
	const up = card.getByRole('button', { name: '↑' });
	await expect(up).toBeDisabled();
	await expect(up).toHaveAttribute('title', 'nuclei selects from convert, so it comes after it');

	// The rename of a scan changes the entry of convert.
	const scanCard = await openScan(page);
	await scanCard.getByRole('button', { name: 'Rename' }).click();
	await scanCard.getByLabel('new id').fill('plate_scan');
	await expect(scanCard.getByTestId('rename')).toContainText('step convert · primary · from');
	await scanCard.getByRole('button', { name: 'Rename', exact: true }).click();
	await expect
		.poll(async () => {
			const flow = await stored(request);
			return [flow.scans[0].id, flow.steps[0].primary.from[0].scan];
		})
		.toEqual(['plate_scan', 'plate_scan']);
	await settle(page);

	// Export, a change, and the import of the file brings the workflow back.
	await openStep(page, 'Segment nuclei');
	const download = page.waitForEvent('download');
	await page.getByTestId('workflow-menu').click();
	await page.getByTestId('workflow-export').click();
	const file = join(info.outputPath(), 'workflow.json');
	await (await download).saveAs(file);
	const exported = JSON.parse(readFileSync(file, 'utf-8'));
	expect(exported.steps[1].id).toBe('nuclei');
	await card.getByRole('button', { name: 'Rename' }).click();
	await card.getByLabel('new id').fill('segment_again');
	await card.getByRole('button', { name: 'Rename', exact: true }).click();
	await expect.poll(async () => (await stored(request)).steps[1].id).toBe('segment_again');
	await page.getByTestId('import-file').setInputFiles(file);
	await expect(page.getByTestId('import')).toContainText('Import workflow.json');
	await page.getByRole('button', { name: 'Use it' }).click();
	await expect.poll(async () => (await stored(request)).steps[1].id).toBe('nuclei');
	expect(await stored(request)).toEqual(exported);

	// A file that is not JSON is refused, and changes nothing.
	const bad = join(info.outputPath(), 'bad.json');
	writeFileSync(bad, '{ not json');
	await page.getByTestId('import-file').setInputFiles(bad);
	await expect(page.getByTestId('import')).toContainText('not JSON');
	await expect(page.getByRole('button', { name: 'Use it' })).toHaveCount(0);
});

// P8: the parameters. A widget for each parameter from the JSON Schema of the task,
// the description as a tooltip, a dot and "reset" on a value that is not the default, and
// under the field that changed last the cost of the next run.
test.describe('the parameters', () => {
	const parametersOf = async (request, name, step = 'segment') =>
		(await (await request.get(`/api/datasets/${name}/workflow`)).json()).steps.find((one) => one.id === step).parameters;
	const field = (card, name) => card.locator(`[data-testid="param"][data-name="${name}"]`);

	test('a slider, a value out of range, reset, and the cost of the next run', async ({ page, request }) => {
		const name = 'params-a';
		await demo(request, name);
		await openProject(page, name);
		const card = await openStep(page, 'Segment nuclei');

		// The threshold of the demo has two ends: a slider with a field.
		await expect(field(card, 'threshold')).toHaveAttribute('data-widget', 'slider');
		await expect(field(card, 'min_size')).toHaveAttribute('data-widget', 'number');
		await expect(field(card, 'label_name')).toHaveAttribute('data-widget', 'string');
		await expect(card.locator('[data-testid="param-changed"][data-name="threshold"]')).toHaveCount(0);
		await expect(card.getByTestId('next-run')).toHaveCount(0);

		// The field: the value is stored, the field has a dot, and the next run is said
		// under it, from the preview of the draft.
		await card.locator('#p-threshold').fill('0.3');
		await card.locator('#p-threshold').blur();
		await expect.poll(async () => (await parametersOf(request, name)).threshold).toBe(0.3);
		await expect(card.locator('[data-testid="param-changed"][data-name="threshold"]')).toBeVisible();
		const cost = card.locator('[data-testid="next-run"][data-name="threshold"]');
		await expect(cost).toHaveAttribute('data-jobs', /^[1-9]\d*$/);

		// The slider moves the same value.
		await card.locator('[data-testid="param-slider"][data-name="threshold"]').fill('0.7');
		await expect.poll(async () => (await parametersOf(request, name)).threshold).toBe(0.7);
		await expect(card.locator('#p-threshold')).toHaveValue('0.7');

		// A value out of the limits is said beside the field.
		await card.locator('#p-threshold').fill('1.5');
		await card.locator('#p-threshold').blur();
		await expect(card.locator('[data-testid="param-invalid"][data-name="threshold"]')).toHaveText('< 1');
		// The server refuses the run: the line says so, as the Run button does, with no counts.
		await expect(cost).toHaveAttribute('data-refused', 'true');
		await expect(cost).not.toHaveAttribute('data-jobs');

		// Reset: back to the default of the task, which the workflow does not hold.
		await card.locator('[data-testid="param-reset"][data-name="threshold"]').click();
		await expect.poll(async () => 'threshold' in (await parametersOf(request, name))).toBe(false);
		await expect(card.locator('[data-testid="param-changed"][data-name="threshold"]')).toHaveCount(0);
		await expect(card.locator('[data-testid="param-default"][data-name="threshold"]')).toHaveAttribute('data-value', '0.5');
		await expect(card.locator('#p-threshold')).toHaveValue('');
	});

	test('none, a short enum and a nested model, as the real segmentation has them', async ({ page, request }) => {
		// The schema of threshold_segmentation of basic-analysis-tasks, put on the
		// segment task of the demo: only the page reads it.
		const CHANNEL = {
			description: 'One channel of an image: by its label, by its wavelength id, or by its index.',
			properties: {
				label: { anyOf: [{ type: 'string' }, { type: 'null' }], default: null },
				wavelength_id: { anyOf: [{ type: 'string' }, { type: 'null' }], default: null },
				index: { anyOf: [{ minimum: 0, type: 'integer' }, { type: 'null' }], default: null }
			},
			type: 'object'
		};
		const SCHEMA = {
			$defs: { Channel: CHANNEL },
			properties: {
				label_name: { type: 'string', description: 'The name of the new label.' },
				channel: { $ref: '#/$defs/Channel', default: { label: null, wavelength_id: null, index: 0 } },
				threshold: {
					anyOf: [{ minimum: 0, type: 'number' }, { type: 'null' }],
					default: null,
					description: 'The intensity above which a pixel is of an object; none: Otsu.'
				},
				connectivity: { default: 1, enum: [1, 2, 3], type: 'integer' }
			},
			required: ['label_name'],
			type: 'object'
		};
		await page.route('**/api/packages', async (route) => {
			const response = await route.fetch();
			const packages = await response.json();
			for (const one of packages) for (const task of one.tasks || []) if (task.name === 'segment') task.parameters = SCHEMA;
			await route.fulfill({ response, json: packages });
		});
		const name = 'params-b';
		await demo(request, name);
		await openProject(page, name);
		const card = await openStep(page, 'Segment nuclei');

		// anyOf [number, null]: a number field, empty for none, with its description.
		await expect(field(card, 'threshold')).toHaveAttribute('data-widget', 'number');
		await expect(card.locator('#p-threshold')).toHaveAttribute('placeholder', 'none');
		await card.locator('[data-testid="about"][data-name="threshold"]').hover();
		await expect(card.locator('[data-testid="about-text"][data-name="threshold"]')).toContainText('none: Otsu');
		await card.locator('#p-threshold').fill('120');
		await card.locator('#p-threshold').blur();
		await expect.poll(async () => (await parametersOf(request, name)).threshold).toBe(120);
		await card.locator('#p-threshold').fill('');
		await card.locator('#p-threshold').blur();
		await expect.poll(async () => 'threshold' in (await parametersOf(request, name))).toBe(false);

		// A short enum: a segmented control, and the number stays a number.
		await expect(field(card, 'connectivity')).toHaveAttribute('data-widget', 'segmented');
		await card.locator('[data-testid="param-choice"][data-name="connectivity"] [data-value="2"]').click();
		await expect.poll(async () => (await parametersOf(request, name)).connectivity).toBe(2);
		await expect(card.locator('[data-testid="param-changed"][data-name="connectivity"]')).toBeVisible();

		// A nested model through $ref: a group that folds, with the default in its head.
		await expect(field(card, 'channel')).toHaveAttribute('data-widget', 'group');
		const group = card.locator('[data-testid="param-group"][data-name="channel"]');
		await expect(group).toContainText('index 0');
		await expect(card.locator('#p-channel-label')).toHaveCount(0);
		await group.click();
		await expect(card.locator('#p-channel-index')).toHaveAttribute('placeholder', '0');
		await card.locator('#p-channel-label').fill('DAPI');
		await card.locator('#p-channel-label').blur();
		await expect.poll(async () => (await parametersOf(request, name)).channel).toEqual({ label: 'DAPI' });
		await expect(group).toContainText('label DAPI');

		// The last field of the group emptied: the default of the task again, not {}.
		await card.locator('#p-channel-label').fill('');
		await card.locator('#p-channel-label').blur();
		await expect.poll(async () => 'channel' in (await parametersOf(request, name))).toBe(false);
		await expect(group).toContainText('index 0');
		await card.locator('#p-channel-label').fill('DAPI');
		await card.locator('#p-channel-label').blur();
		await expect.poll(async () => (await parametersOf(request, name)).channel).toEqual({ label: 'DAPI' });

		// JSON is the way out, for the whole model.
		await card.locator('[data-testid="param-group-fields"][data-name="channel"]').getByRole('button', { name: 'JSON' }).click();
		await expect(card.locator('#p-channel-json')).toHaveValue('{"label":"DAPI"}');
		await card.locator('#p-channel-json').fill('{"wavelength_id": "A01_C01"}');
		await card.locator('#p-channel-json').blur();
		await expect.poll(async () => (await parametersOf(request, name)).channel).toEqual({ wavelength_id: 'A01_C01' });

		// Reset the group: the default of the task again.
		await card.locator('[data-testid="param-reset"][data-name="channel"]').click();
		await expect.poll(async () => 'channel' in (await parametersOf(request, name))).toBe(false);
	});
});
