// The small copy of a real plate of OME-Zarr 0.4 (Fractal v2 data, the Fractal demos),
// for the local tests: OME_EXPLORER_REAL_DATA names the plate, read only. The copy
// (tests/fixtures/copy_plate.py: 4 wells, the coarsest levels, the tables, and a plate
// table joined with ngio) and what polars computes from it are written once, and kept.
import { test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { DATA_FOLDER, REAL, REAL_EXPECTED, REAL_OBJECT, REAL_TABLE, REAL_VIEW } from './fixtures/paths.js';

const here = import.meta.dirname;
const SOURCE = process.env.OME_EXPLORER_REAL_DATA;
const python = (script, ...args) =>
	execFileSync('pixi', ['run', '-e', 'explorer-fixtures', 'python', script, ...args], {
		stdio: 'inherit',
		env: { ...process.env, PYTHONWARNINGS: 'ignore' }
	});

test('the copy of the real plate is on disk, with what polars and ngio say of it', () => {
	test.skip(!SOURCE, 'OME_EXPLORER_REAL_DATA names no plate');
	const folder = resolve(DATA_FOLDER, REAL);
	const plate = resolve(folder, 'plate.zarr');
	if (!existsSync(resolve(plate, `tables/${REAL_TABLE}`))) {
		rmSync(folder, { recursive: true, force: true });
		const partial = `${folder}.partial`;
		rmSync(partial, { recursive: true, force: true });
		mkdirSync(partial, { recursive: true });
		python(resolve(here, 'fixtures/copy_plate.py'), SOURCE, resolve(partial, 'plate.zarr'), '--table', REAL_TABLE);
		rmSync(REAL_EXPECTED, { force: true });
		renameSync(partial, folder);
	}
	if (!existsSync(REAL_EXPECTED)) {
		const parquet = resolve(plate, `tables/${REAL_TABLE}/table.parquet`);
		const { feature, filter } = REAL_VIEW;
		python(resolve(here, '../../explorer-core/testing/expected.py'), parquet, REAL_EXPECTED, feature, filter.column, String(filter.min), String(filter.max));
	}
	const object = resolve(DATA_FOLDER, 'real-object.json');
	if (!existsSync(object)) {
		const { row, column, image, feature, masking } = REAL_OBJECT;
		python(resolve(here, 'fixtures/real_object.py'), plate, row, column, image, REAL_TABLE, feature, masking, object);
	}
});
