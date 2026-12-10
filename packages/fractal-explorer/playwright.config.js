// The tests of the page, in the Google Chrome of the machine, on the built page.
// Run with `pixi run -e explorer explorer-test` (the spike fixture) or
// `explorer-test-demo` (the demo dataset, which a real app writes); both build first.
//
// serve.mjs (explorer-core/testing) serves the built page (dist) and, on another port, the data
// (tests/data): another origin, as the data service of the app is. Not `vite preview`,
// which allows one preview of a project at a time.
import { defineConfig } from '@playwright/test';

/** The server of the page and of the data, with range requests: the core's. */
const SERVE = '../explorer-core/testing/serve.mjs';

// Ports of their own, not the spike's 8997, which other test runs of this machine use.
export const PAGE_PORT = Number(process.env.EXPLORER_PAGE_PORT ?? 4317);
export const DATA_PORT = Number(process.env.EXPLORER_DATA_PORT ?? 8417);
export const DATA = `http://127.0.0.1:${DATA_PORT}`;

export default defineConfig({
	testDir: 'tests',
	timeout: 60_000,
	expect: { timeout: 20_000 },
	workers: 1,
	reporter: process.env.CI ? 'line' : 'list',
	use: { baseURL: `http://127.0.0.1:${PAGE_PORT}`, trace: 'retain-on-failure', viewport: { width: 1400, height: 1000 } },
	projects: [
		// The fixtures: each is written once, in tests/data, and kept.
		{ name: 'spike-fixture', testMatch: /spike\.setup\.js/, timeout: 600_000 },
		{ name: 'demo-fixture', testMatch: /demo\.setup\.js/, timeout: 600_000 },
		{ name: 'tasks-fixture', testMatch: /tasks\.setup\.js/, timeout: 900_000 },
		{
			name: 'spike',
			testMatch: /(spike|explore|viewer|tree)\.spec\.js/,
			dependencies: ['spike-fixture'],
			use: { browserName: 'chromium', channel: 'chrome' }
		},
		{
			name: 'tasks',
			testMatch: /tasks\.spec\.js/,
			dependencies: ['tasks-fixture'],
			timeout: 900_000,
			use: { browserName: 'chromium', channel: 'chrome' }
		},
		{
			// Local only: FRACTAL_REAL_DATA names a CellVoyager acquisition.
			name: 'real',
			testMatch: /real\.spec\.js/,
			use: { browserName: 'chromium', channel: 'chrome' }
		},
		{
			name: 'demo',
			testMatch: /demo\.spec\.js/,
			dependencies: ['demo-fixture'],
			use: { browserName: 'chromium', channel: 'chrome' }
		}
	],
	webServer: [
		{
			command: `node ${SERVE} dist ${PAGE_PORT}`,
			url: `http://127.0.0.1:${PAGE_PORT}/__requests`,
			reuseExistingServer: false
		},
		{
			command: `node ${SERVE} tests/data ${DATA_PORT}`,
			url: `${DATA}/__requests`,
			reuseExistingServer: false
		}
	]
});
