// The demo dataset, as the app writes it: a real app on a home folder of its own
// (tests/data/demo-home), the demo of the app, its scan and one run of its workflow
// to the end. Then the app stops; the data stays, and tests/serve.mjs serves it.
// Needs the environments app and tasks. Written once and kept: delete
// tests/data/demo-home to write it again.
import { test } from '@playwright/test';
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { withApp } from './app.js';
import { DATA_FOLDER, DEMO_HOME, DEMO_NAME as NAME } from './fixtures/paths.js';

const HOME = resolve(DATA_FOLDER, DEMO_HOME);
const READY = resolve(HOME, 'ready');

test('the demo dataset is on disk, after one run of its workflow', async ({ request }) => {
	if (existsSync(READY)) return;
	rmSync(HOME, { recursive: true, force: true });
	await withApp(request, { home: HOME }, async (app) => {
		await app.post('/demo', { name: NAME, rows: 'AB', columns: 2, fields: 2 });
		await app.post(`/datasets/${NAME}/scan`, { scans: ['convert_init'] });
		const run = await app.run(NAME);
		writeFileSync(READY, `${run.run}\n`);
	});
});
