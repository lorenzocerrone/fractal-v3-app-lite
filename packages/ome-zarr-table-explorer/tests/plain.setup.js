// The plain fixture, in OME-Zarr 0.4 and in 0.5: written once by the environment
// explorer-fixtures (tests/fixtures/make_plain_fixture.py) and kept in tests/data. A
// write that did not end leaves no fixture: it goes to a folder of its own, which is
// moved in place at the end.
import { test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DATA_FOLDER, DRUGS, VERSIONS, plainExpected, plainFolder } from './fixtures/paths.js';

const here = import.meta.dirname;
const EXPECTED_SCRIPT = resolve(here, '../../explorer-core/testing/expected.py');

for (const version of VERSIONS) {
	test(`the plain fixture in OME-Zarr ${version} is on disk, with what polars computes from its plate table`, () => {
		const folder = resolve(DATA_FOLDER, plainFolder(version));
		const expected = plainExpected(version);
		if (!existsSync(resolve(folder, 'plate.zarr/tables/big_features/table.parquet'))) {
			rmSync(folder, { recursive: true, force: true });
			const partial = `${folder}.partial`;
			rmSync(partial, { recursive: true, force: true });
			mkdirSync(partial, { recursive: true });
			const script = resolve(here, 'fixtures/make_plain_fixture.py');
			execFileSync('pixi', ['run', '-e', 'explorer-fixtures', 'python', script, resolve(partial, 'plate.zarr'), '--ngff', version], {
				stdio: 'inherit',
				env: { ...process.env, PYTHONWARNINGS: 'ignore::FutureWarning' }
			});
			rmSync(expected, { force: true });
			renameSync(partial, folder);
		}
		if (!existsSync(expected)) {
			const drugs = resolve(DATA_FOLDER, 'plain-drugs.json');
			writeFileSync(drugs, JSON.stringify(DRUGS));
			const parquet = resolve(folder, 'plate.zarr/tables/big_features/table.parquet');
			execFileSync('pixi', ['run', '-e', 'explorer-fixtures', 'python', EXPECTED_SCRIPT, parquet, expected, 'feat_0', 'feat_1', '0.5', '1', drugs], {
				stdio: 'inherit'
			});
		}
	});
}
