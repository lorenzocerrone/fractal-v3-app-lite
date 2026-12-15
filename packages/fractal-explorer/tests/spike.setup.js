// The spike fixture, as a Fractal dataset: written once by the environment
// explorer-fixtures (tests/fixtures/make_spike_fixture.py), about 190 MB, and kept in
// tests/data/spike. A write that did not end leaves no fixture: it goes to a folder
// of its own, which is moved in place at the end.
import { test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { existsSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { DATA_FOLDER, SPIKE_CSV, SPIKE_DRUGS, SPIKE_EXPECTED as EXPECTED, SPIKE as NAME } from './fixtures/paths.js';

const here = import.meta.dirname;
const SPIKE = resolve(DATA_FOLDER, NAME);

test('the spike fixture is on disk, with what polars computes from its plate table', () => {
	// A fixture of before the condition tables is written again.
	if (!existsSync(resolve(SPIKE, 'plate.zarr/A/01/0/tables/condition_table/table.csv'))) write();
	if (!existsSync(EXPECTED)) {
		const parquet = resolve(SPIKE, 'plate.zarr/tables/big_features/table.parquet');
		const script = resolve(here, '../../explorer-core/testing/expected.py');
		const drugs = resolve(DATA_FOLDER, 'spike-drugs.json');
		writeFileSync(drugs, JSON.stringify(SPIKE_DRUGS));
		execFileSync('pixi', ['run', '-e', 'explorer-fixtures', 'python', script, parquet, EXPECTED, 'feat_0', 'feat_1', '0.5', '1', drugs], {
			stdio: 'inherit'
		});
	}
});

test('the spike with its image feature tables in CSV is on disk', () => {
	// The same images and tables, the feature tables of the images written by ngio
	// in CSV, and a plate table of a thousand rows: a few megabytes.
	const folder = resolve(DATA_FOLDER, SPIKE_CSV);
	if (existsSync(resolve(folder, 'plate.zarr/A/02/0/tables/nuclei_features/table.csv'))) return;
	rmSync(folder, { recursive: true, force: true });
	const partial = `${folder}.partial`;
	rmSync(partial, { recursive: true, force: true });
	const script = resolve(here, 'fixtures/make_spike_fixture.py');
	execFileSync('pixi', ['run', '-e', 'explorer-fixtures', 'python', script, partial, '--plate-rows', '1000', '--features-backend', 'csv'], {
		stdio: 'inherit',
		env: { ...process.env, PYTHONWARNINGS: 'ignore::FutureWarning' }
	});
	renameSync(partial, folder);
});

function write() {
	rmSync(SPIKE, { recursive: true, force: true });
	const partial = `${SPIKE}.partial`;
	rmSync(partial, { recursive: true, force: true });
	execFileSync('pixi', ['run', '-e', 'explorer-fixtures', 'python', resolve(here, 'fixtures/make_spike_fixture.py'), partial], {
		stdio: 'inherit',
		env: { ...process.env, PYTHONWARNINGS: 'ignore::FutureWarning' }
	});
	rmSync(EXPECTED, { force: true });
	renameSync(partial, SPIKE);
}
