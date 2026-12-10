// What the browser tests of the explorers share: reading the page. Each app's tests
// run with their own Playwright, so the helpers take its `expect`:
//
//   import { expect } from '@playwright/test';
//   export const { catalogueRows, ready, ... } = pageHelpers(expect);

/** The requests that the data server (serve.mjs) saw, and a way to forget them. */
export const dataRequests = (data) => ({
	/** The data server forgets the requests it saw. */
	clearRequests: async (request) => {
		await request.delete(`${data}/__requests`);
	},
	/** The requests that the data server saw since the last clear. */
	requests: async (request) => (await request.get(`${data}/__requests`)).json()
});

/** @param {typeof import('@playwright/test').expect} expect */
export function pageHelpers(expect) {
	/** The rows of the catalogue, as the page shows them. */
	async function catalogueRows(page) {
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
	const fact = (page, name) => page.getByTestId(`fact-${name}`).locator('dd');

	/** The address of the explorer on a table of a source, with a view. */
	const exploreUrl = (source, table, view = null) =>
		`/#${new URLSearchParams({ source, table, ...(view ? { view: JSON.stringify(view) } : {}) })}`;

	/** Wait until each plot of the page has drawn the answer to the view of its URL. */
	async function ready(page) {
		const root = page.getByTestId('explore');
		await expect(root).toHaveAttribute('data-ready', 'true', { timeout: 60_000 });
		const stamp = await root.getAttribute('data-stamp');
		for (const plot of ['scatter', 'histogram', 'heatmap']) await expect(page.getByTestId(plot)).toHaveAttribute('data-stamp', stamp);
	}

	/** What the heatmap draws: `{ A01: value }` for each well with a value. */
	const heatmap = (page) =>
		page.getByTestId('heatmap').evaluate((element) => {
			const { x, y, z } = element.data[0];
			const out = {};
			y.forEach((row, r) => x.forEach((column, c) => z[r][c] !== null && (out[`${row}${column.padStart(2, '0')}`] = z[r][c])));
			return out;
		});

	/** The view in the URL of the page. */
	const urlView = (page) => JSON.parse(new URLSearchParams(new URL(page.url()).hash.slice(1)).get('view'));

	function sameNumbers(actual, wanted) {
		expect(Object.keys(actual).sort()).toEqual(Object.keys(wanted).sort());
		for (const [well, value] of Object.entries(wanted)) {
			expect(Math.abs(actual[well] - value), `${well}: ${actual[well]} for ${value}`).toBeLessThan(1e-9 * Math.max(1, Math.abs(value)));
		}
	}

	/**
	 * Click a point of the scatter, in the trace of that name: the one with this `x` value,
	 * or the first one with none.
	 */
	async function clickPoint(page, name, x = null) {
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

	return { catalogueRows, fact, exploreUrl, ready, heatmap, urlView, sameNumbers, clickPoint };
}
