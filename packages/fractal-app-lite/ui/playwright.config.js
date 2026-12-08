// The UI tests: a real app on a free home folder, in the Google Chrome of the machine.
// Run with `pixi run -e app ui-test`, which builds the UI first.
import { defineConfig } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const PORT = 8766;
const home = process.env.FRACTAL_LITE_HOME || mkdtempSync(join(tmpdir(), 'fractal-lite-ui-'));
const root = resolve(import.meta.dirname, '../../..');

export default defineConfig({
	testDir: 'tests',
	timeout: 120_000,
	expect: { timeout: 60_000 },
	workers: 1,
	reporter: process.env.CI ? 'line' : 'list',
	use: { baseURL: `http://127.0.0.1:${PORT}`, trace: 'retain-on-failure' },
	projects: [{ name: 'chrome', use: { browserName: 'chromium', channel: 'chrome' } }],
	webServer: {
		command: `pixi run -e app uvicorn fractal_app_lite.api:app --host 127.0.0.1 --port ${PORT}`,
		cwd: root,
		url: `http://127.0.0.1:${PORT}/api/health`,
		env: { FRACTAL_LITE_HOME: home },
		reuseExistingServer: false,
		timeout: 120_000
	}
});
