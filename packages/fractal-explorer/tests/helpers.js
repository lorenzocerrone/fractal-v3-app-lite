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
				freshness: cell('freshness'),
				tables: [...group.querySelectorAll('[data-testid="table"]')].map((one) => one.dataset.path)
			};
		})
	);
}

/** The value of a fact of the summary. */
export const fact = (page, name) => page.getByTestId(`fact-${name}`).locator('dd');

/** The address of the explorer on a table of a source, with a view. */
export const exploreUrl = (source, table, view = null) =>
	`/#${new URLSearchParams({ source, table, ...(view ? { view: JSON.stringify(view) } : {}) })}`;

/** Wait until each plot of the page has drawn the answer to the view of its URL. */
export async function ready(page) {
	const root = page.getByTestId('explore');
	await expect(root).toHaveAttribute('data-ready', 'true', { timeout: 60_000 });
	const stamp = await root.getAttribute('data-stamp');
	for (const plot of ['scatter', 'histogram', 'heatmap']) await expect(page.getByTestId(plot)).toHaveAttribute('data-stamp', stamp);
}

/** What the heatmap draws: `{ A01: value }` for each well with a value. */
export const heatmap = (page) =>
	page.getByTestId('heatmap').evaluate((element) => {
		const { x, y, z } = element.data[0];
		const out = {};
		y.forEach((row, r) => x.forEach((column, c) => z[r][c] !== null && (out[`${row}${column.padStart(2, '0')}`] = z[r][c])));
		return out;
	});

/** The view in the URL of the page. */
export const urlView = (page) => JSON.parse(new URLSearchParams(new URL(page.url()).hash.slice(1)).get('view'));

export function sameNumbers(actual, wanted) {
	expect(Object.keys(actual).sort()).toEqual(Object.keys(wanted).sort());
	for (const [well, value] of Object.entries(wanted)) {
		expect(Math.abs(actual[well] - value), `${well}: ${actual[well]} for ${value}`).toBeLessThan(1e-9 * Math.max(1, Math.abs(value)));
	}
}

/**
 * Click a point of the scatter, in the trace of that name: the one with this `x` value,
 * or the first one with none.
 */
export async function clickPoint(page, name, x = null) {
	const where = await page.getByTestId('scatter').evaluate(
		(element, [name, x]) => {
			const trace = element._fullData.find((one) => one.name === name);
			const i = x === null ? 0 : Array.from(trace.x).findIndex((value) => Math.abs(value - x) < 1e-3 * Math.abs(x));
			const { xaxis, yaxis } = element._fullLayout;
			const box = element.getBoundingClientRect();
			return { x: box.left + xaxis._offset + xaxis.l2p(trace.x[i]), y: box.top + yaxis._offset + yaxis.l2p(trace.y[i]) };
		},
		[name, x]
	);
	await page.mouse.click(where.x, where.y);
}
