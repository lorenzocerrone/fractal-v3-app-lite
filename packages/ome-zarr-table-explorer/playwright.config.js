// The tests of the page, in the Google Chrome of the machine, on the built page.
// Run with `pixi run -e explorer ome-explorer-test` (the plain fixtures, in OME-Zarr 0.4
// and 0.5), which builds first.
//
// serve.mjs (explorer-core/testing) serves the built page (dist) and, on another port,
// the data (tests/data): another origin, as a real server of data is.
import { defineConfig } from '@playwright/test';

/** The server of the page and of the data, with range requests: the core's. */
const SERVE = '../explorer-core/testing/serve.mjs';

// Ports of their own, not those of the v3 explorer's tests (4317, 8417), so the two can run at once.
export const PAGE_PORT = Number(process.env.OME_EXPLORER_PAGE_PORT ?? 4337);
export const DATA_PORT = Number(process.env.OME_EXPLORER_DATA_PORT ?? 8437);
export const DATA = `http://127.0.0.1:${DATA_PORT}`;

const chrome = { browserName: 'chromium', channel: 'chrome' };

export default defineConfig({
	testDir: 'tests',
	timeout: 60_000,
	expect: { timeout: 20_000 },
	workers: 1,
	reporter: process.env.CI ? 'line' : 'list',
	use: { baseURL: `http://127.0.0.1:${PAGE_PORT}`, trace: 'retain-on-failure', viewport: { width: 1400, height: 1000 } },
	projects: [
		// The fixtures: each is written once, in tests/data, and kept.
		{ name: 'plain-fixture', testMatch: /plain\.setup\.js/, timeout: 600_000 },
		{ name: 'plain', testMatch: /plain\.spec\.js/, dependencies: ['plain-fixture'], use: chrome },
		{
			// Local only: OME_EXPLORER_REAL_DATA names a plate of OME-Zarr 0.4 (the Fractal demos).
			name: 'real-fixture',
			testMatch: /real\.setup\.js/,
			timeout: 900_000
		},
		{ name: 'real', testMatch: /real\.spec\.js/, dependencies: ['real-fixture'], timeout: 300_000, use: chrome }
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
