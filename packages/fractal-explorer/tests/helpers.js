// What the tests of the page share: the requests that the data server saw, and the
// rows of the catalogue.
import { expect } from '@playwright/test';
import { DATA } from '../playwright.config.js';

/** The data server forgets the requests it saw. */
export async function clearRequests(request) {
	await request.delete(`${DATA}/__requests`);
}

/** The requests that the data server saw since the last clear. */
export async function requests(request) {
	return (await request.get(`${DATA}/__requests`)).json();
}

/** The rows of the catalogue, as the page shows them. */
export async function catalogueRows(page) {
	await expect(page.getByTestId('catalogue')).toBeVisible();
	return page.getByTestId('table-group').evaluateAll((groups) =>
		groups.map((group) => {
			const cell = (id) => group.querySelector(`[data-testid="${id}"]`)?.textContent?.trim() ?? '';
			return {
				name: group.dataset.name,
				level: cell('level'),
				kind: cell('kind'),
				format: cell('format'),
				region: cell('region'),
				task: cell('task'),
				count: cell('count'),
				tables: [...group.querySelectorAll('[data-testid="table"]')].map((one) => one.dataset.path)
			};
		})
	);
}

/** The value of a fact of the summary. */
export const fact = (page, name) => page.getByTestId(`fact-${name}`).locator('dd');
