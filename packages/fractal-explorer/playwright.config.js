// The tests of the page, in the Google Chrome of the machine, on the built page.
// Run with `pixi run -e explorer explorer-test` (the spike fixture) or
// `explorer-test-demo` (the demo dataset, which a real app writes); both build first.
//
// The page is served by `vite preview`; the data by tests/serve.mjs, from tests/data,
// on another port: another origin, as the data service of the app is.
import { defineConfig } from '@playwright/test';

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
	use: { baseURL: `http://127.0.0.1:${PAGE_PORT}`, trace: 'retain-on-failure' },
	projects: [
		// The fixtures: each is written once, in tests/data, and kept.
		{ name: 'spike-fixture', testMatch: /spike\.setup\.js/, timeout: 600_000 },
		{ name: 'demo-fixture', testMatch: /demo\.setup\.js/, timeout: 600_000 },
		{
			name: 'spike',
			testMatch: /spike\.spec\.js/,
			dependencies: ['spike-fixture'],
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
			command: `npx vite preview --port ${PAGE_PORT} --strictPort --host 127.0.0.1`,
			url: `http://127.0.0.1:${PAGE_PORT}`,
			reuseExistingServer: false
		},
		{
			command: `node tests/serve.mjs tests/data ${DATA_PORT}`,
			url: `${DATA}/__requests`,
			reuseExistingServer: false
		}
	]
});
