// The workflow editor: a rename of a step with its references, a nested condition,
// undo and redo, filters, and a round trip through a file. Each check reads the
// workflow that the server stores.
import { test, expect } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const NAME = 'editor';

async function setup(request) {
	const { token } = await (await request.get('/api/session')).json();
	const body = { name: NAME, rows: 'A', columns: 1, fields: 1 };
	const answer = await request.post('/api/demo', { headers: { 'x-fractal-token': token }, data: body });
	expect(answer.ok()).toBe(true);
}

const stored = async (request) => (await request.get(`/api/datasets/${NAME}/workflow`)).json();
const settle = (page) => page.waitForTimeout(700); // one change of the undo, and saved

test('rename, conditions, undo, filters and a file', async ({ page, request }, info) => {
	await setup(request);
	await page.goto('/');
	await page.getByLabel('dataset').selectOption(NAME);
	const card = page.locator('section.step', { has: page.getByRole('heading', { name: 'Segment nuclei' }) });
	await card.getByRole('heading', { name: 'Segment nuclei' }).click();

	// A rename of the id: the page lists each reference that changes.
	await card.getByRole('button', { name: 'rename' }).click();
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

	// A nested condition: any of two lines, then a group inside.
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
	await page.getByRole('button', { name: '↶ undo' }).click();
	await expect.poll(async () => (await stored(request)).steps[1].primary.where.any.length).toBe(2);
	await page.getByRole('button', { name: '↷ redo' }).click();
	await expect.poll(async () => (await stored(request)).steps[1].primary.where.any.length).toBe(3);
	// The keyboard does the same, out of a text field.
	await page.locator('h1').click();
	await page.keyboard.press('ControlOrMeta+z');
	await expect.poll(async () => (await stored(request)).steps[1].primary.where.any.length).toBe(2);
	await page.keyboard.press('ControlOrMeta+Shift+z');
	await expect.poll(async () => (await stored(request)).steps[1].primary.where.any.length).toBe(3);
	await settle(page);

	// A filter, named in the condition, and its rename.
	await page.getByRole('button', { name: /^filters/ }).click();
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
	const scanCard = page.locator('section.scan');
	await scanCard.getByRole('button', { name: 'rename' }).click();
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
	const download = page.waitForEvent('download');
	await page.getByRole('button', { name: 'export' }).click();
	const file = join(info.outputPath(), 'workflow.json');
	await (await download).saveAs(file);
	const exported = JSON.parse(readFileSync(file, 'utf-8'));
	expect(exported.steps[1].id).toBe('nuclei');
	await card.getByRole('button', { name: 'rename' }).click();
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
