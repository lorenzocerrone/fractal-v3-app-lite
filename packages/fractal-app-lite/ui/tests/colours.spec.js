// The colour of a step and of a scan, picked by a person: of the project, kept by
// the application, and shown wherever the step has its colour.
import { test, expect } from '@playwright/test';
import { chooseLens, demo, finishRun, openProject, outlineRow } from './helpers.js';

const fill = (one) => one.evaluate((found) => getComputedStyle(found).backgroundColor);
const row = (page, key) => page.locator(`[data-testid="tree-row"][data-key="${key}"]`);
const LABEL = 'plate.zarr/A/1/0/labels/nuclei';

test('a person picks the colour of a step and of a scan: the card, the tree and a reload show it, and "Automatic" takes it back', async ({ page, request }) => {
	const name = 'colours';
	const api = await demo(request, name);
	await finishRun(api, name);
	await openProject(page, name);

	// A step: its card in the list and the square of its nodes in the tree.
	const card = outlineRow(page, 'Segment nuclei');
	const square = card.locator('.square');
	const before = await fill(square);
	await card.click();
	const pick = page.getByTestId('step-editor').getByTestId('colour-pick');
	await expect(pick).toHaveAttribute('data-colour', 'automatic');
	await pick.click();
	await page.getByTestId('colour-list').locator('[data-colour="plum"]').click();
	await expect(page.getByTestId('colour-list')).toHaveCount(0);
	await expect(pick).toHaveAttribute('data-colour', 'plum');
	await expect.poll(() => fill(square)).toBe('rgb(149, 72, 134)');
	await chooseLens(page, 'all');
	await expect.poll(() => fill(row(page, `${LABEL}|`).locator('.dot.square'))).toBe('rgb(149, 72, 134)');
	// A pick is no change of the workflow: nothing to save, nothing to run.
	expect((await api.get(`/datasets/${name}`)).colours).toEqual({ segment: 'plum' });

	// A scan: grey at first; with a colour, its nodes have it in the tree.
	const well = row(page, 'plate.zarr/A/1|');
	await expect(well.locator('.dot.square')).toHaveCount(0);
	await outlineRow(page, 'convert_init').click();
	const scanPick = page.getByTestId('scan-editor').getByTestId('colour-pick');
	await scanPick.click();
	await page.getByTestId('colour-list').locator('[data-colour="blue"]').click();
	await expect.poll(() => fill(well.locator('.dot.square'))).toBe('rgb(70, 130, 204)');

	// The application keeps it: a reload shows it.
	await page.reload();
	await expect.poll(() => fill(outlineRow(page, 'Segment nuclei').locator('.square'))).toBe('rgb(149, 72, 134)');

	// "Automatic": the colour by the order again.
	await outlineRow(page, 'Segment nuclei').click();
	await page.getByTestId('step-editor').getByTestId('colour-pick').click();
	await page.getByTestId('colour-list').locator('[data-colour="automatic"]').click();
	await expect.poll(() => fill(outlineRow(page, 'Segment nuclei').locator('.square'))).toBe(before);
});
