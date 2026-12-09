// The demo dataset, as the app writes it: a real app on a home folder of its own
// (tests/data/demo-home), the demo of the app, its scan and one run of its workflow
// to the end. Then the app stops; the data stays, and tests/serve.mjs serves it.
// Needs the environments app and tasks. Written once and kept: delete
// tests/data/demo-home to write it again.
import { expect, test } from '@playwright/test';
import { spawn } from 'node:child_process';
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { DATA_FOLDER, DEMO_HOME, DEMO_NAME as NAME } from './fixtures/paths.js';

const root = resolve(import.meta.dirname, '../../..');
const HOME = resolve(DATA_FOLDER, DEMO_HOME);
const READY = resolve(HOME, 'ready');
const PORT = 8768;
const app = `http://127.0.0.1:${PORT}`;

test('the demo dataset is on disk, after one run of its workflow', async ({ request }) => {
	if (existsSync(READY)) return;
	rmSync(HOME, { recursive: true, force: true });
	const server = spawn('pixi', ['run', '-e', 'app', 'uvicorn', 'fractal_app_lite.api:app', '--host', '127.0.0.1', '--port', String(PORT)], {
		cwd: root,
		env: { ...process.env, FRACTAL_LITE_HOME: HOME },
		stdio: 'inherit',
		detached: true
	});
	try {
		await expect.poll(async () => (await request.get(`${app}/api/health`).catch(() => null))?.ok() ?? false, { timeout: 120_000 }).toBe(true);
		const { token } = await (await request.get(`${app}/api/session`)).json();
		const headers = { 'x-fractal-token': token };
		const post = async (path, data) => {
			const answer = await request.post(`${app}/api${path}`, { headers, data });
			expect(answer.ok(), `POST ${path}: ${answer.status()} ${await answer.text()}`).toBe(true);
			return answer.json();
		};
		await post('/demo', { name: NAME, rows: 'AB', columns: 2, fields: 2 });
		await post(`/datasets/${NAME}/scan`, { scans: ['convert_init'] });
		const { run } = await post(`/datasets/${NAME}/runs`);
		await expect
			.poll(async () => (await (await request.get(`${app}/api/runs/${run}`)).json()).state, { timeout: 300_000 })
			.toBe('complete');
		writeFileSync(READY, `${run}\n`);
	} finally {
		process.kill(-server.pid, 'SIGTERM');
	}
});
