// The page in the Google Chrome of the machine, on the fixture (tests/make_fixture.py),
// served by tests/serve.mjs as the data service of the app would serve it.
import { defineConfig } from "@playwright/test";

export const DATA_PORT = 8997;
export const PAGE_PORT = 5179;

export default defineConfig({
  testDir: "tests",
  testMatch: "*.spec.ts",
  timeout: 60_000,
  use: {
    channel: "chrome",
    viewport: { width: 1000, height: 700 },
    deviceScaleFactor: 1,
    baseURL: `http://127.0.0.1:${PAGE_PORT}`,
  },
  webServer: [
    { command: `node tests/serve.mjs tests/data ${DATA_PORT}`, port: DATA_PORT, reuseExistingServer: true },
    // The page as it is built, so that the tests check what ships.
    { command: `npx vite build && npx vite preview --port ${PAGE_PORT} --strictPort --host 127.0.0.1`, port: PAGE_PORT, reuseExistingServer: true, timeout: 120_000 },
  ],
});
