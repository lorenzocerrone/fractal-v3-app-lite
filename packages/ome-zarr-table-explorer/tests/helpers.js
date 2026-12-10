// What the tests of the page share: the requests that the data server saw, and the
// page helpers of the explorers (explorer-core/testing/page.js).
import { expect } from '@playwright/test';
import { dataRequests, pageHelpers } from 'explorer-core/testing/page.js';
import { DATA } from '../playwright.config.js';

export const { clearRequests, requests } = dataRequests(DATA);
export const { catalogueRows, fact, exploreUrl, ready, heatmap, urlView, sameNumbers, clickPoint } = pageHelpers(expect);

/** The address of the explorer on a table of an OME-Zarr: the folder that holds it, its name. */
export const exploreAt = (source, node, table, view = null) =>
	`/#${new URLSearchParams({ source, node, table, ...(view ? { view: JSON.stringify(view) } : {}) })}`;

/** The scatter answers the view (a table of one image has no plate, so no heatmap). */
export async function scatterReady(page) {
	const root = page.getByTestId('explore');
	await expect(root).toHaveAttribute('data-ready', 'true', { timeout: 60_000 });
	await expect(page.getByTestId('scatter')).toHaveAttribute('data-stamp', await root.getAttribute('data-stamp'));
}

/** What the table by condition shows: `{ label, rows, value }` for each value. */
export const byCondition = (page) =>
	page.getByTestId('by-condition').locator('tbody tr').evaluateAll((rows) =>
		rows.map((row) => ({
			label: row.dataset.label,
			rows: Number(row.children[1].textContent.replace(/,/g, '')),
			value: row.querySelector('[data-testid="group-value"]').textContent
		}))
	);
