// The shared pieces of `lib/ui/`, on their sheet at /ui.
import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
	await page.goto('/ui');
	await expect(page.getByTestId('ui-sheet')).toBeVisible();
});

test('each state has a chip in the colour of the look', async ({ page }) => {
	const chips = page.getByTestId('ui-states').locator('[data-state]');
	await expect(chips).toHaveCount(8);
	const colours = Object.fromEntries(
		await chips.evaluateAll((all) => all.map((chip) => [chip.dataset.state, getComputedStyle(chip).color]))
	);
	// Green for what exists, petrol for what runs next or now, amber, red, and the
	// neutral for queued and deleted: five colours, the shape and the word tell the rest.
	expect(colours.rerun).toBe(colours.new);
	expect(colours.running).toBe(colours.new);
	expect(colours.deleted).toBe(colours.queued);
	expect(new Set(Object.values(colours)).size).toBe(5);
	await expect(chips.and(page.locator('[data-state="failed"]'))).toContainText('1');
});

test('each type of node has an icon, and an unknown type the diamond', async ({ page }) => {
	const icons = page.getByTestId('ui-icons').locator('svg[data-type]');
	await expect(icons).toHaveCount(7);
	await expect(page.getByRole('img', { name: 'plate' })).toBeVisible();
	await expect(page.locator('svg[data-type="roi_table"]')).toHaveClass(/other/);
	// With no step that made it, an icon has the grey of a scan, whatever its type.
	const colours = await icons.evaluateAll((all) => all.slice(0, 3).map((icon) => getComputedStyle(icon).color));
	expect(new Set(colours).size).toBe(1);
});

test('the icon of a node takes the colour of the step that made it', async ({ page }) => {
	const colour = (locator) => locator.evaluate((one) => getComputedStyle(one).color);
	const swatch = (name) =>
		page.locator(`[data-step="${name}"]`).evaluate((chip) => getComputedStyle(chip.firstElementChild).backgroundColor);
	const made = page.getByTestId('ui-icons-made').locator('svg[data-type]');
	await expect(made).toHaveCount(2);
	expect(await colour(made.first())).toBe(await swatch('convert'));
	expect(await colour(made.last())).toBe(await swatch('nuclei'));
	expect(await colour(made.first())).not.toBe(await colour(page.getByRole('img', { name: 'image' })));
});

test('a step keeps its colour by its place, again after the seventh', async ({ page }) => {
	const swatch = (name) =>
		page.locator(`[data-step="${name}"]`).evaluate((chip) => getComputedStyle(chip.firstElementChild).backgroundColor);
	expect(await swatch('convert')).toBe(await swatch('classify'));
	expect(await swatch('nuclei')).toBe(await swatch('qc'));
	expect(await swatch('convert')).not.toBe(await swatch('measure'));
	await expect(page.locator('[data-step="nuclei"]')).toHaveText('Segment nuclei');
});

test('a segmented control: a click and the arrows choose, a disabled option is skipped', async ({ page }) => {
	const group = page.getByTestId('ui-segmented');
	const value = page.getByTestId('ui-segmented-value');
	await expect(group.getByRole('radio', { name: 'Next run' })).toHaveAttribute('aria-checked', 'true');
	await group.getByRole('radio', { name: 'Outputs' }).click();
	await expect(value).toHaveText('out');
	await page.keyboard.press('ArrowRight');
	await expect(value).toHaveText('next');
	await expect(group.getByRole('radio', { name: 'Next run' })).toBeFocused();
	await page.keyboard.press('ArrowLeft');
	await expect(value).toHaveText('out');
	await expect(group.locator('[data-value="run"]')).toBeDisabled();
});

test('a menu opens, chooses, and closes with Escape or a click elsewhere', async ({ page }) => {
	const trigger = page.getByTestId('ui-menu');
	await expect(page.getByRole('menu')).toHaveCount(0);
	await trigger.click();
	await expect(trigger).toHaveAttribute('aria-expanded', 'true');
	await expect(page.getByRole('menuitem', { name: 'Export…' })).toBeFocused();
	await page.keyboard.press('ArrowDown');
	await expect(page.getByRole('menuitem', { name: 'Import…' })).toBeFocused();
	await page.keyboard.press('ArrowDown');
	// The disabled item is skipped.
	await expect(page.getByRole('menuitem', { name: 'Delete' })).toBeFocused();
	await page.keyboard.press('Escape');
	await expect(page.getByRole('menu')).toHaveCount(0);
	await expect(trigger).toBeFocused();

	// Tab closes the menu, and the focus goes on from its button, not to the page:
	// back with Shift, to the control before it.
	await trigger.press('ArrowDown');
	await expect(page.getByRole('menuitem', { name: 'Export…' })).toBeFocused();
	await page.keyboard.press('Shift+Tab');
	await expect(page.getByRole('menu')).toHaveCount(0);
	await expect(page.getByTestId('ui-segmented-none').getByRole('radio', { name: 'one' })).toBeFocused();

	await trigger.click();
	await page.getByTestId('ui-menu-export').click();
	await expect(page.getByTestId('ui-menu-chosen')).toHaveText('export');
	await expect(page.getByRole('menu')).toHaveCount(0);

	await trigger.click();
	await page.getByTestId('ui-sheet').locator('h1').click();
	await expect(page.getByRole('menu')).toHaveCount(0);
	await expect(page.getByTestId('ui-menu-chosen')).toHaveText('export');
});

test('a menu near the left edge opens to the right, inside the window', async ({ page }) => {
	await page.getByTestId('ui-menu').click();
	const box = await page.getByRole('menu').boundingBox();
	expect(box.x).toBeGreaterThanOrEqual(0);
});

test('the helpers of the type are opt in: a class "title" of a component keeps its own size', async ({ page }) => {
	const size = await page.evaluate(() => {
		const probe = document.createElement('span');
		probe.className = 'title secondary';
		document.body.append(probe);
		const { fontSize, fontWeight } = getComputedStyle(probe);
		probe.remove();
		return { fontSize, fontWeight };
	});
	expect(size).toEqual({ fontSize: '13px', fontWeight: '400' });
});

test('a segmented control with no option on: the arrows start from the ends', async ({ page }) => {
	const none = page.getByTestId('ui-segmented-none');
	await expect(none.locator('[aria-checked="true"]')).toHaveCount(0);
	await none.getByRole('radio', { name: 'one' }).focus();
	await page.keyboard.press('ArrowLeft');
	await expect(none.getByRole('radio', { name: 'three' })).toHaveAttribute('aria-checked', 'true');
});
