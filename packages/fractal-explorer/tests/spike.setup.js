// The spike fixture, as a Fractal dataset: written once by the environment
// explorer-fixtures (tests/fixtures/make_spike_fixture.py), about 190 MB, and kept in
// tests/data/spike. A write that did not end leaves no fixture: it goes to a folder
// of its own, which is moved in place at the end.
import { test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { existsSync, renameSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';

const here = import.meta.dirname;
export const SPIKE = resolve(here, 'data/spike');

test('the spike fixture is on disk', () => {
	if (existsSync(resolve(SPIKE, 'fractal_dataset.json'))) return;
	const partial = `${SPIKE}.partial`;
	rmSync(partial, { recursive: true, force: true });
	execFileSync('pixi', ['run', '-e', 'explorer-fixtures', 'python', resolve(here, 'fixtures/make_spike_fixture.py'), partial], {
		stdio: 'inherit',
		env: { ...process.env, PYTHONWARNINGS: 'ignore::FutureWarning' }
	});
	renameSync(partial, SPIKE);
});
