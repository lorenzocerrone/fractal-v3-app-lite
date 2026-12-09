// Where the fixtures of the tests are, in tests/data, which tests/serve.mjs serves.
import { resolve } from 'node:path';

export const DATA_FOLDER = resolve(import.meta.dirname, '../data');
/** The spike fixture: written by tests/fixtures/make_spike_fixture.py. */
export const SPIKE = 'spike';
/** What polars computes from the plate table of the spike (tests/fixtures/expected.py). */
export const SPIKE_EXPECTED = resolve(DATA_FOLDER, 'spike-expected.json');
/** The home folder of the app that writes the demo, and the name of the demo. */
export const DEMO_HOME = 'demo-home';
export const DEMO_NAME = 'explorer';
/** The folder of the demo dataset. */
export const DEMO = `${DEMO_HOME}/demo/${DEMO_NAME}/data`;
