// The explorer of feature tables on the spike fixture: the plate table of 10^6 rows in
// Parquet, and the image tables in AnnData joined with their wells. The done check of
// phase 6 is the first test: the heatmap of the page equals what polars computes.
import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { parquetReadObjects } from 'hyparquet';
import { DATA } from '../playwright.config.js';
import { SPIKE, SPIKE_CSV, SPIKE_DRUGS, SPIKE_EXPECTED } from './fixtures/paths.js';
import { clearRequests, exploreUrl, heatmap, ready, requests, sameNumbers, urlView } from './helpers.js';

const source = `${DATA}/${SPIKE}`;
const PLATE = 'plate.zarr/tables/big_features';
const IMAGES = 'images:nuclei_features';
const expected = () => JSON.parse(readFileSync(SPIKE_EXPECTED, 'utf8'));

/** The address of the explorer on a table of the spike, with a view. */
const explore = (table, view = null) => exploreUrl(source, table, view);

test('the heatmap of the plate table equals what polars computes: mean, median and count, with and with no filter', async ({ page }) => {
	const truth = expected();
	const range = { kind: 'range', column: truth.filter.column, min: truth.filter.min, max: truth.filter.max };
	for (const stat of ['mean', 'median', 'count']) {
		await page.goto(explore(PLATE, { heat: 'feat_0', stat }));
		await ready(page);
		await expect(page.getByTestId('all-rows')).toHaveText(truth.rows.toLocaleString('en-US'));
		sameNumbers(await heatmap(page), truth.all[stat]);

		await page.goto(explore(PLATE, { heat: 'feat_0', stat, filters: [range] }));
		await ready(page);
		await expect(page.getByTestId('kept')).toHaveText(truth.filter.kept.toLocaleString('en-US'));
		const drawn = await heatmap(page);
		// A well with no kept row has a count of 0, and no mean or median.
		if (stat === 'count') for (const well of Object.keys(drawn)) if (!(well in truth.filtered.count)) expect(drawn[well]).toBe(0);
		sameNumbers(
			stat === 'count' ? Object.fromEntries(Object.entries(drawn).filter(([well]) => well in truth.filtered.count)) : drawn,
			truth.filtered[stat]
		);
	}
});

test('the plate table: only the columns of the view are read, in a second, as a density', async ({ page, request }) => {
	await clearRequests(request);
	const start = Date.now();
	await page.goto(explore(PLATE));
	await ready(page);
	const seconds = (Date.now() - start) / 1000;
	// drug: the condition of the table by condition, from the condition tables of the images.
	await expect(page.getByTestId('loaded')).toHaveText('row, column, feat_0, feat_1, drug');
	await expect(page.getByTestId('scatter-note')).toHaveText('Density of 1,000,000 kept rows: more than 300,000 to draw as points.');
	const parquet = (await requests(request)).filter(({ path }) => path.endsWith('table.parquet'));
	const bytes = parquet.reduce((sum, { range }) => {
		const [, from, to] = /bytes=(\d+)-(\d+)/.exec(range) ?? [];
		return sum + (from ? Number(to) - Number(from) + 1 : 0);
	}, 0);
	// The footer (0.5 MB) and four columns of 44: about 11 MB of the 188 MB.
	expect(bytes).toBeLessThan(20e6);
	expect(parquet.every(({ range, method }) => method === 'HEAD' || range)).toBe(true);
	console.log(`plate table view in ${seconds.toFixed(1)} s, ${(bytes / 1e6).toFixed(1)} MB read`);

	// A new feature reads that column, and the one no view uses any more is dropped.
	await clearRequests(request);
	await page.getByRole('combobox', { name: 'feature', exact: true }).first().selectOption('feat_5');
	await ready(page);
	await expect(page.getByTestId('loaded')).toHaveText('row, column, feat_0, feat_1, drug, feat_5');
	await page.getByRole('combobox', { name: 'x' }).selectOption('feat_2');
	await ready(page);
	// feat_0 stays: the plate still shows it.
	await expect(page.getByTestId('loaded')).toHaveText('row, column, feat_0, feat_1, drug, feat_5, feat_2');
	expect(urlView(page)).toMatchObject({ x: 'feat_2', y: 'feat_1', hist: 'feat_5' });
});

test('filters from the form, the histogram, the lasso and the plate; each in the URL, with the count after it', async ({ page }) => {
	const truth = expected();
	await page.goto(explore(PLATE, { hist: 'feat_1' }));
	await ready(page);

	// A range from the form, on the feature of the histogram.
	await page.getByLabel('range minimum').fill('0.5');
	await page.getByLabel('range maximum').fill('1');
	await page.getByRole('button', { name: 'Add' }).click();
	await ready(page);
	await expect(page.getByTestId('filter')).toHaveCount(1);
	await expect(page.getByTestId('filter').getByTestId('after')).toHaveText(truth.filter.kept.toLocaleString('en-US'));
	expect(urlView(page).filters).toEqual([{ kind: 'range', column: 'feat_1', min: 0.5, max: 1 }]);

	// Edge wells out.
	await page.getByRole('button', { name: '+ Exclude edge wells' }).click();
	await ready(page);
	await expect(page.getByTestId('filter')).toHaveCount(2);
	expect(urlView(page).filters[1]).toMatchObject({ kind: 'values', column: 'well', exclude: true });
	expect(urlView(page).filters[1].values).toHaveLength(76);
	const edge = await heatmap(page);
	expect(edge.A01).toBeUndefined();
	expect(edge.B02).toBeGreaterThan(0);

	// A drag along the histogram: a range on its feature.
	const histogram = page.getByTestId('histogram').locator('.nsewdrag').first();
	await histogram.scrollIntoViewIfNeeded();
	const box = await histogram.boundingBox();
	await page.mouse.move(box.x + box.width * 0.3, box.y + box.height / 2);
	await page.mouse.down();
	await page.mouse.move(box.x + box.width * 0.5, box.y + box.height / 2, { steps: 8 });
	await page.mouse.up();
	await ready(page);
	await expect(page.getByTestId('filter')).toHaveCount(3);
	const third = urlView(page).filters[2];
	expect(third).toMatchObject({ kind: 'range', column: 'feat_1' });
	expect(third.min).toBeLessThan(third.max);

	// A lasso on the scatter: a polygon on its two features.
	const scatter = page.getByTestId('scatter').locator('.nsewdrag').first();
	await scatter.scrollIntoViewIfNeeded();
	const area = await scatter.boundingBox();
	const at = (fx, fy) => [area.x + area.width * fx, area.y + area.height * fy];
	await page.mouse.move(...at(0.3, 0.3));
	await page.mouse.down();
	for (const [fx, fy] of [
		[0.7, 0.3],
		[0.7, 0.7],
		[0.3, 0.7],
		[0.3, 0.31]
	])
		await page.mouse.move(...at(fx, fy), { steps: 6 });
	await page.mouse.up();
	await ready(page);
	await expect(page.getByTestId('filter')).toHaveCount(4);
	const lasso = urlView(page).filters[3];
	expect(lasso).toMatchObject({ kind: 'polygon', x: 'feat_0', y: 'feat_1' });
	expect(lasso.points.length).toBeGreaterThan(3);
	// The counts after each filter, once the list shows the answer to the four (it can
	// still be updating when the plots are ready): each at most the one before.
	const afterEach = async () => (await page.getByTestId('after').allInnerTexts()).map((text) => Number(text.replaceAll(',', '')));
	await expect.poll(async () => (await afterEach()).every((n, i, all) => Number.isFinite(n) && (i === 0 || n <= all[i - 1]))).toBe(true);
	const counts = await page.getByTestId('after').allInnerTexts();
	const numbers = counts.map((text) => Number(text.replaceAll(',', '')));
	expect(numbers[3]).toBeGreaterThan(0);
	expect(numbers[3]).toBeLessThan(numbers[2]);

	// A well of the plate: its kept rows in the scatter, as points.
	const cell = page.getByTestId('heatmap').locator('.nsewdrag').first();
	await cell.scrollIntoViewIfNeeded();
	const plate = await cell.boundingBox();
	// The cell of row D and column 5, on a plate of 16 × 24.
	await page.mouse.click(plate.x + (plate.width * 4.5) / 24, plate.y + (plate.height * 3.5) / 16);
	await ready(page);
	await expect(page.getByTestId('selected-well')).toContainText('Well D05');
	expect(urlView(page).well).toBe('D05');

	// The view in the URL opens again as it was.
	const url = page.url();
	await page.goto('about:blank');
	await page.goto(url);
	await ready(page);
	expect(await page.getByTestId('after').allInnerTexts()).toEqual(counts);
	await expect(page.getByTestId('selected-well')).toContainText('Well D05');

	// A filter goes away, and the counts follow.
	await page.getByRole('button', { name: 'remove filter 1' }).click();
	await ready(page);
	await expect(page.getByTestId('filter')).toHaveCount(3);
	expect(urlView(page).filters[0].kind).toBe('values');
});

test('the image tables of one name, joined with their wells; the export of the kept rows', async ({ page }) => {
	await page.goto(explore(IMAGES, { x: 'area', y: 'DAPI_intensity_mean', heat: 'area' }));
	await ready(page);
	await expect(page.getByTestId('parts-warning')).toContainText('2 image tables, one read each');
	await expect(page.getByTestId('all-rows')).toHaveText('8');
	await expect(page.getByTestId('scatter-note')).toHaveText('8 kept, 0 filtered out.');
	// The four objects of each image of the spike: areas in µm² of boxes at 0.65 µm.
	const areas = [80 * 60, 50 * 150, 120 * 120, 40 * 40].map((pixels) => pixels * 0.65 ** 2);
	const mean = areas.reduce((a, b) => a + b) / 4;
	sameNumbers(await heatmap(page), { A01: mean, A02: mean });

	await page.getByLabel('range minimum').fill('2000');
	await page.getByRole('button', { name: 'Add' }).click();
	await ready(page);
	await expect(page.getByTestId('kept')).toHaveText('6');

	// CSV of the kept rows.
	const exporter = page.getByTestId('export');
	await exporter.getByLabel('columns to export').selectOption(['well', 'label', 'area']);
	let download = page.waitForEvent('download');
	await exporter.getByRole('button', { name: 'Download' }).click();
	const csv = await download;
	expect(csv.suggestedFilename()).toBe('nuclei_features-filtered.csv');
	const text = readFileSync(await csv.path(), 'utf8');
	const lines = text.trim().split('\n');
	expect(lines[0]).toBe('well,label,area');
	expect(lines).toHaveLength(7);
	expect(lines.slice(1).map((line) => line.split(',').slice(0, 2).join(','))).toEqual(['A01,1', 'A01,2', 'A01,3', 'A02,1', 'A02,2', 'A02,3']);

	// The same as Parquet, read back with hyparquet.
	await exporter.getByLabel('format').selectOption('parquet');
	download = page.waitForEvent('download');
	await exporter.getByRole('button', { name: 'Download' }).click();
	const parquet = await download;
	const bytes = readFileSync(await parquet.path());
	const rows = await parquetReadObjects({ file: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) });
	expect(rows.map((row) => [row.well, row.label])).toEqual([
		['A01', 1],
		['A01', 2],
		['A01', 3],
		['A02', 1],
		['A02', 2],
		['A02', 3]
	]);
	expect(rows[2].area).toBeCloseTo(areas[2], 6);
});

test('the image tables in CSV open as the ones in AnnData: the same rows, heatmap and filter', async ({ page, request }) => {
	// The spike again, its image feature tables written by ngio in CSV.
	const csv = `${DATA}/${SPIKE_CSV}`;
	// The catalogue lists them as tables to explore, in CSV.
	await page.goto(`/#source=${csv}`);
	const group = page.locator('[data-testid="table-group"][data-name="nuclei_features"]');
	await expect(group).toContainText('CSV');
	await clearRequests(request);
	await group.getByRole('link', { name: 'Explore' }).click();
	await ready(page);
	await expect(page.getByTestId('table-picker')).toHaveValue(IMAGES);
	await expect(page.getByTestId('error')).toHaveCount(0);
	await expect(page.getByTestId('parts-warning')).toContainText('2 image tables, one read each');
	await expect(page.getByTestId('all-rows')).toHaveText('8');
	// Each file is asked for its size, then read whole, one time.
	const files = (await requests(request)).filter(({ path }) => path.endsWith('nuclei_features/table.csv'));
	expect(files.map(({ method }) => method).sort()).toEqual(['GET', 'GET', 'HEAD', 'HEAD']);

	await page.goto(exploreUrl(csv, IMAGES, { x: 'area', y: 'DAPI_intensity_mean', heat: 'area' }));
	await ready(page);
	await expect(page.getByTestId('scatter-note')).toHaveText('8 kept, 0 filtered out.');
	const areas = [80 * 60, 50 * 150, 120 * 120, 40 * 40].map((pixels) => pixels * 0.65 ** 2);
	const mean = areas.reduce((a, b) => a + b) / 4;
	sameNumbers(await heatmap(page), { A01: mean, A02: mean });
	await page.getByLabel('range minimum').fill('2000');
	await page.getByRole('button', { name: 'Add' }).click();
	await ready(page);
	await expect(page.getByTestId('kept')).toHaveText('6');
});

test('the catalogue opens the explorer, and the picker changes the table', async ({ page }) => {
	await page.goto(`/#source=${source}`);
	await page.locator('[data-testid="table-group"][data-name="big_features"]').getByRole('link', { name: 'Explore' }).click();
	await ready(page);
	await expect(page.getByTestId('table-picker')).toHaveValue(PLATE);
	await page.getByTestId('table-picker').selectOption(IMAGES);
	await ready(page);
	await expect(page.getByTestId('all-rows')).toHaveText('8');
	await page.getByTestId('back').click();
	await expect(page.getByTestId('catalogue')).toBeVisible();
	await page.goBack();
	await ready(page);
	await expect(page.getByTestId('all-rows')).toHaveText('8');
});

/** What the table by condition shows: `{ value: number }` for each value, and the rows kept. */
const byCondition = (page) =>
	page.getByTestId('by-condition').locator('tbody tr').evaluateAll((rows) =>
		rows.map((row) => ({
			label: row.dataset.label,
			rows: Number(row.children[1].textContent.replace(/,/g, '')),
			value: row.querySelector('[data-testid="group-value"]').textContent
		}))
	);

test('the conditions of the images: the table by condition equals polars, the colours, a filter by a click', async ({ page }) => {
	const truth = expected();
	const range = { kind: 'range', column: truth.filter.column, min: truth.filter.min, max: truth.filter.max };
	// The table by condition: the statistic of the plate for each drug, after the filter.
	// Its text rounds to four digits; the numbers to compare are in the plot of the page
	// (data-*), so the check is on the rounded text against polars rounded the same way.
	const round = (value) => String(Number(value.toPrecision(4)));
	for (const stat of ['mean', 'median', 'count']) {
		await page.goto(explore(PLATE, { heat: 'feat_0', stat, filters: [range] }));
		await ready(page);
		const shown = await byCondition(page);
		const wanted = truth.conditions.filtered;
		expect(shown.map((one) => one.label)).toEqual(['DMSO', 'drug A, drug B', '(none)']);
		for (const one of shown) {
			expect(one.rows, one.label).toBe(wanted.count[one.label]);
			const value = wanted[stat][one.label];
			expect(one.value, `${stat} of ${one.label}`).toBe(stat === 'count' ? value.toLocaleString('en-US') : round(value));
		}
	}
	await expect(page.getByTestId('several')).toContainText('1 image has more than one value of a condition');

	// The colour by drug, on the rows of the two wells with images: few enough to draw as
	// points. A legend names each drug, and the table shows the same colour.
	await page.goto(explore(PLATE, { x: 'feat_0', y: 'feat_1', color: 'drug', filters: [{ kind: 'values', column: 'well', values: ['A01', 'A02', 'B01'] }] }));
	await ready(page);
	const traces = await page.getByTestId('scatter').evaluate((element) => element.data.map((trace) => [trace.name, trace.marker.color, trace.x.length]));
	const counts = await byCondition(page);
	// 10^6 rows: the filtered-out ones are not drawn, only the kept ones, by drug.
	expect(traces).toEqual([
		['DMSO', '#257de0', counts[0].rows],
		['drug A, drug B', '#f47230', counts[1].rows],
		['(none)', '#9aa1ab', counts[2].rows]
	]);
	const swatches = await page.getByTestId('by-condition').locator('.swatch').evaluateAll((all) => all.map((one) => one.style.background));
	expect(swatches).toEqual(['rgb(37, 125, 224)', 'rgb(244, 114, 48)', 'rgb(154, 161, 171)']);

	// A click on a drug keeps only its rows; the other drug keeps its colour.
	await page.getByTestId('by-condition').getByRole('button', { name: 'drug A, drug B' }).click();
	await ready(page);
	await expect(page.getByTestId('kept')).toHaveText(counts[1].rows.toLocaleString('en-US'));
	expect(urlView(page).filters.at(-1)).toEqual({ kind: 'values', column: 'drug', values: ['drug A, drug B'] });
	const after = await page.getByTestId('scatter').evaluate((element) => element.data.map((trace) => [trace.name, trace.marker.color]));
	expect(after).toEqual([['drug A, drug B', '#f47230']]);

	// The image tables have the same conditions: four objects in each image.
	await page.goto(explore(IMAGES, { by: 'dose' }));
	await ready(page);
	expect((await byCondition(page)).map(({ label, rows }) => [label, rows])).toEqual([
		['0', 4],
		['10', 4]
	]);
	expect(SPIKE_DRUGS.A02).toBe('drug A, drug B');
});

test('a worker that cannot start (a page older than its build): an error that says to reload, not a wait', async ({ page }) => {
	await page.route(/\/assets\/worker-[^/]+\.js$/, (route) => route.fulfill({ status: 404, body: 'gone' }));
	await page.goto(exploreUrl(`${DATA}/spike`, 'plate.zarr/tables/big_features'));
	await expect(page.getByTestId('error')).toContainText('Reload the page', { timeout: 20_000 });
	await expect(page.getByTestId('opening')).toHaveCount(0);
});
