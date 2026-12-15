// What the tests of the page share: the requests that the data server saw, and the
// page helpers of the explorers (explorer-core/testing/page.js).
import { expect } from '@playwright/test';
import { dataRequests, pageHelpers } from 'explorer-core/testing/page.js';
import { DATA } from '../playwright.config.js';

export const { clearRequests, requests } = dataRequests(DATA);
export const { catalogueRows, fact, exploreUrl, ready, heatmap, urlView, sameNumbers, clickPoint } = pageHelpers(expect);

/** The scatter answers the view (a table of one image has no plate, so no heatmap). */
export async function scatterReady(page) {
	const root = page.getByTestId('explore');
	await expect(root).toHaveAttribute('data-ready', 'true', { timeout: 60_000 });
	await expect(page.getByTestId('scatter')).toHaveAttribute('data-stamp', await root.getAttribute('data-stamp'));
}
