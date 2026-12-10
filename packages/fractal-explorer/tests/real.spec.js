// The explorer on a real plate (local only, never in CI): FRACTAL_REAL_DATA names the
// folder of one CellVoyager acquisition. A real app converts it with
// cellvoyager-converter, with a CSV of the conditions of the wells, then segments,
// measures and joins the tables of the plate with basic-analysis-tasks. The done
// checks of the phases on real data: the catalogue, a plate table that is up to date,
// the heatmap of `area` by well and the table by condition equal to polars. Run with:
//
//     FRACTAL_REAL_DATA=<folder with MeasurementData.mlf> pixi run -e explorer explorer-test-real
import { expect, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DATA } from '../playwright.config.js';
import { withApp } from './app.js';
import { DATA_FOLDER } from './fixtures/paths.js';
import { catalogueRows, exploreUrl, fact, heatmap, ready, sameNumbers } from './helpers.js';

const RAW = process.env.FRACTAL_REAL_DATA;
const HOME = resolve(DATA_FOLDER, 'real-home');
const FOLDER = resolve(HOME, 'screen');
const EXPECTED = resolve(DATA_FOLDER, 'real-expected.json');
const source = `${DATA}/real-home/screen`;
const PLATE = 'plate.zarr/tables/nuclei_plate';

const ROWS = 'ABCDEFGH';
/** The conditions of each well of a 96-well plate: a drug by the parity of the column. */
const drug = (column) => (column % 2 ? 'drug A' : 'DMSO');

function writeConditions(file) {
	const lines = ['row,column,drug,dose'];
	for (const row of ROWS) for (let column = 1; column <= 12; column++) lines.push(`${row},${column},${drug(column)},${10 * column}`);
	writeFileSync(file, `${lines.join('\n')}\n`);
	const ofWell = {};
	for (const row of ROWS) for (let column = 1; column <= 12; column++) ofWell[`${row}${String(column).padStart(2, '0')}`] = drug(column);
	return ofWell;
}

const ANALYSIS = { package: 'basic-analysis-tasks', version: '0.1.0' };
const CONVERTER = { package: 'cellvoyager-converter', version: '0.1.0' };
const IMAGES = { from: [{ step: 'convert', output: 'image' }] };
const workflow = (conditions) => ({
	scans: [
		{
			id: 'convert_init',
			task: { ...CONVERTER, name: 'convert_cellvoyager_init' },
			parameters: { acquisition_path: RAW, plate_name: 'plate', condition_table_path: conditions }
		}
	],
	steps: [
		{ id: 'convert', name: 'Convert', task: { ...CONVERTER, name: 'convert_cellvoyager_compute' }, parameters: { levels: 3 }, primary: { from: [{ scan: 'convert_init', output: 'unit' }] } },
		{ id: 'segment', name: 'Segment', task: { ...ANALYSIS, name: 'threshold_segmentation' }, parameters: { label_name: 'nuclei', channel: { index: 0 }, threshold: null }, primary: IMAGES },
		{
			id: 'measure',
			name: 'Measure',
			task: { ...ANALYSIS, name: 'measure_features' },
			parameters: { table_name: 'nuclei_features' },
			primary: IMAGES,
			secondary: { label: { related: [{ type: 'derived_from', from: [{ step: 'segment', output: 'label' }] }] } }
		},
		{
			id: 'plate_table',
			name: 'Plate table',
			task: { ...ANALYSIS, name: 'plate_table' },
			parameters: { table_name: 'nuclei_plate' },
			primary: { from: [{ scan: 'convert_init', output: 'plate' }] },
			secondary: { tables: { related: [{ type: 'descendant_of', from: [{ step: 'measure', output: 'table' }] }] } }
		}
	]
});

test.skip(!RAW, 'FRACTAL_REAL_DATA names no acquisition');
test.describe.configure({ mode: 'serial' });

test('a real app writes the plate: conversion with conditions, segmentation, measurement, plate table', async ({ request }) => {
	test.setTimeout(30 * 60_000);
	const marker = resolve(HOME, 'ready');
	if (existsSync(marker) && readFileSync(marker, 'utf8').trim() === RAW) return;
	rmSync(HOME, { recursive: true, force: true });
	rmSync(EXPECTED, { force: true });
	mkdirSync(HOME, { recursive: true });
	const conditions = resolve(HOME, 'conditions.csv');
	writeFileSync(resolve(HOME, 'of-well.json'), JSON.stringify(writeConditions(conditions)));
	await withApp(request, { home: resolve(HOME, 'app') }, async (app) => {
		await app.post('/datasets', { name: 'real', folder: FOLDER, ome_zarr_version: '0.5' });
		for (const command of [CONVERTER.package, ANALYSIS.package]) await app.post('/packages', { command });
		await app.put('/datasets/real/workflow', workflow(conditions));
		await app.post('/datasets/real/scan', { scans: ['convert_init'] });
		const run = await app.run('real');
		for (const step of run.counts) expect(step.failed, step.step).toBe(0);
	});
	writeFileSync(marker, `${RAW}\n`);
});

test('the explorer on the real plate: catalogue, heatmap and table by condition equal polars', async ({ page }) => {
	test.setTimeout(5 * 60_000);
	if (!existsSync(EXPECTED)) {
		const parquet = resolve(FOLDER, PLATE, 'table.parquet');
		const script = resolve(import.meta.dirname, '../../explorer-core/testing/expected.py');
		// A filter that keeps every row: the table by condition after it is the whole table.
		execFileSync('pixi', ['run', '-e', 'explorer-fixtures', 'python', script, parquet, EXPECTED, 'area', 'area', '0', '1e12', resolve(HOME, 'of-well.json')], { stdio: 'inherit' });
	}
	const truth = JSON.parse(readFileSync(EXPECTED, 'utf8'));

	await page.goto(`/#source=${source}`);
	await expect(fact(page, 'wells')).toHaveText('2');
	const rows = await catalogueRows(page);
	const row = (name) => rows.find((one) => one.name === name);
	expect(row('nuclei_plate')).toMatchObject({ level: 'Plate', kind: 'feature', format: 'Parquet', region: 'none', freshness: 'up to date' });
	expect(row('nuclei_features')).toMatchObject({ level: 'Image', kind: 'feature', format: 'AnnData', region: 'nuclei' });
	expect(row('condition_table')).toMatchObject({ level: 'Image', kind: 'condition', format: 'CSV', task: 'cellvoyager-converter convert_cellvoyager_compute 0.1.0' });

	for (const table of [PLATE, 'images:nuclei_features']) {
		for (const stat of ['mean', 'median', 'count']) {
			await page.goto(exploreUrl(source, table, { heat: 'area', stat, by: 'drug' }));
			await ready(page);
			await expect(page.getByTestId('all-rows')).toHaveText(truth.rows.toLocaleString('en-US'));
			const drawn = await heatmap(page);
			for (const [well, value] of Object.entries(drawn)) if (!(well in truth.all.count)) expect(value, well).toBe(0);
			sameNumbers(Object.fromEntries(Object.entries(drawn).filter(([well]) => well in truth.all.count)), truth.all[stat]);
			const groups = await page.getByTestId('by-condition').locator('tbody tr').evaluateAll((all) =>
				all.map((one) => [one.dataset.label, Number(one.children[1].textContent.replace(/,/g, '')), one.querySelector('[data-testid="group-value"]').textContent])
			);
			const wanted = truth.conditions.filtered;
			expect(groups.map(([label]) => label).sort()).toEqual(Object.keys(wanted.count).sort());
			for (const [label, kept, text] of groups) {
				expect(kept, label).toBe(wanted.count[label]);
				const value = wanted[stat][label];
				expect(text, `${stat} of ${label}`).toBe(stat === 'count' ? value.toLocaleString('en-US') : String(Number(value.toPrecision(4))));
			}
		}
	}
});
