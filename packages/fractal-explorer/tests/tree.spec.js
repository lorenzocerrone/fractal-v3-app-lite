// The tree of the dataset, on the spike fixture: the nodes, a search, the filters by
// kind, the record of a node, its actions, and the chosen node in the address.
import { expect, test } from '@playwright/test';
import { DATA } from '../playwright.config.js';

const spike = `${DATA}/spike`;
const at = (tree) => `/#${new URLSearchParams({ source: spike, tree })}`;
const shown = (page) => page.getByTestId('tree-rows').locator('[role="treeitem"]').evaluateAll((items) => items.map((one) => `${one.dataset.kind} ${one.dataset.id}`));

test('the Tree tab: the dataset open, a click opens a node and shows its record; the address keeps the node', async ({ page }) => {
	await page.goto(`/#${new URLSearchParams({ source: spike })}`);
	await page.getByTestId('tab-tree').click();
	await expect(page.getByTestId('tree-details')).toHaveAttribute('data-kind', 'dataset');
	expect(await shown(page)).toEqual(['dataset ', 'plate plate.zarr']);

	await page.getByTestId('tree-rows').getByText('plate.zarr', { exact: true }).click();
	await expect(page.getByTestId('tree-details')).toHaveAttribute('data-id', 'plate.zarr');
	expect(await shown(page)).toEqual(['dataset ', 'plate plate.zarr', 'group plate.zarr/tables', 'well plate.zarr/A/01', 'well plate.zarr/A/02']);
	await expect(page.getByTestId('tree-holds')).toContainText('Wells2');
	await expect(page.getByTestId('tree-record')).toContainText('spike-tasks');
	expect(new URLSearchParams(new URL(page.url()).hash.slice(1)).get('tree')).toBe('plate.zarr');

	// A reload: the same node, and the path to it open.
	await page.reload();
	await expect(page.getByTestId('tree-details')).toHaveAttribute('data-id', 'plate.zarr');
	// The Tables tab goes back to the list of tables.
	await page.getByTestId('tab-tables').click();
	await expect(page.getByTestId('tree')).toHaveCount(0);
	await expect(page.locator('[data-testid="table-group"]').first()).toBeVisible();
});

test('a search shows what matches and the nodes above it; a kind can be hidden', async ({ page }) => {
	await page.goto(at(''));
	await page.getByTestId('tree-search').fill('ROI');
	expect(await shown(page)).toEqual([
		'dataset ',
		'plate plate.zarr',
		'well plate.zarr/A/01',
		'image plate.zarr/A/01/0',
		'group plate.zarr/A/01/0/tables',
		'table plate.zarr/A/01/0/tables/nuclei_ROI_table',
		'well plate.zarr/A/02',
		'image plate.zarr/A/02/0',
		'group plate.zarr/A/02/0/tables',
		'table plate.zarr/A/02/0/tables/nuclei_ROI_table'
	]);
	await page.getByTestId('kind-well').click();
	await expect(page.getByTestId('kind-well')).toHaveAttribute('aria-pressed', 'false');
	expect((await shown(page)).filter((row) => row.startsWith('well'))).toEqual([]);
	await page.getByTestId('tree-search').fill('nothing here');
	await expect(page.getByText('No node matches “nothing here”.')).toBeVisible();
});

test('a feature table: Explore opens it; a label: its block is read, and it shows over its image', async ({ page }) => {
	await page.goto(at('plate.zarr/A/01/0/tables/nuclei_features'));
	const details = page.getByTestId('tree-details');
	await expect(details).toHaveAttribute('data-kind', 'table');
	await expect(page.getByTestId('tree-record')).toContainText('region');
	await expect(page.getByTestId('tree-record')).toContainText('nuclei');

	await page.goto(at('plate.zarr/A/01/0/labels/nuclei'));
	await expect(details).toHaveAttribute('data-kind', 'label');
	await expect(page.getByTestId('tree-record')).not.toContainText('Reading');
	await page.getByTestId('tree-view').click();
	const viewer = page.getByTestId('viewer');
	await expect(viewer).toHaveAttribute('data-loaded', 'true', { timeout: 60_000 });
	await expect(viewer).toHaveAttribute('data-label', 'on');
	await expect(viewer).toHaveAttribute('data-image', 'plate.zarr/A/01/0');

	await page.goto(at('plate.zarr/A/01/0/tables/nuclei_features'));
	await page.getByTestId('tree-explore').click();
	await expect(page.getByTestId('explore')).toHaveAttribute('data-ready', 'true', { timeout: 60_000 });
	expect(new URLSearchParams(new URL(page.url()).hash.slice(1)).get('table')).toBe('plate.zarr/A/01/0/tables/nuclei_features');
});
