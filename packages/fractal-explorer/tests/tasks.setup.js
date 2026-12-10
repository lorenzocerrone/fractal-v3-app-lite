// The fixture of phase 1: a plate that the real tasks write. A real app on its own
// home folder (tests/data/tasks-home) makes the demo plate (example tasks: the raw
// files and their conversion), then segments, measures and joins the tables of the
// plate with basic-analysis-tasks. Needs the environments app, tasks and
// basic-analysis-tasks. Written once and kept: delete tests/data/tasks-home to write it
// again.
import { test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { withApp } from './app.js';
import { DATA_FOLDER, TASKS, TASKS_EXPECTED, TASKS_HOME, TASKS_NAME } from './fixtures/paths.js';

const HOME = resolve(DATA_FOLDER, TASKS_HOME);
const READY = resolve(HOME, 'ready');

test('a plate written by the real tasks, with its plate table, and what polars computes from it', async ({ request }) => {
	if (!existsSync(READY)) await write(request);
	if (!existsSync(TASKS_EXPECTED)) {
		// The area by well, and after a filter on the mean intensity of the first channel.
		const parquet = resolve(DATA_FOLDER, TASKS, 'plate.zarr/tables/nuclei_plate/table.parquet');
		const script = resolve(import.meta.dirname, '../../explorer-core/testing/expected.py');
		const filter = ['channel_0_intensity_mean', '400', '600'];
		execFileSync('pixi', ['run', '-e', 'explorer-fixtures', 'python', script, parquet, TASKS_EXPECTED, 'area', ...filter], {
			stdio: 'inherit'
		});
	}
});

async function write(request) {
	rmSync(TASKS_EXPECTED, { force: true });
	rmSync(HOME, { recursive: true, force: true });
	await withApp(request, { home: HOME }, async (app) => {
		await app.analysisDataset(TASKS_NAME, { rows: 'ABC', columns: 4, fields: 2 });
		const run = await app.run(TASKS_NAME);
		writeFileSync(READY, `${run.run}\n`);
	});
}
