// Where the fixtures of the tests are, in tests/data, which tests/serve.mjs serves.
import { resolve } from 'node:path';

export const DATA_FOLDER = resolve(import.meta.dirname, '../data');
/** The spike fixture: written by tests/fixtures/make_spike_fixture.py. */
export const SPIKE = 'spike';
/** The spike with its image feature tables in CSV, and a small plate table. */
export const SPIKE_CSV = 'spike-csv';
/** What polars computes from the plate table of the spike (explorer-core/testing/expected.py). */
export const SPIKE_EXPECTED = resolve(DATA_FOLDER, 'spike-expected.json');
/** The home folder of the app that writes the demo, and the name of the demo. */
export const DEMO_HOME = 'demo-home';
export const DEMO_NAME = 'explorer';
/** The folder of the demo dataset. */
export const DEMO = `${DEMO_HOME}/demo/${DEMO_NAME}/data`;
/** The home folder of the app that writes the fixture of the real tasks, and its name. */
export const TASKS_HOME = 'tasks-home';
export const TASKS_NAME = 'analysis';
/** The folder of the dataset that the real tasks write. */
export const TASKS = `${TASKS_HOME}/demo/${TASKS_NAME}/data`;
/** What polars computes from the plate table of the real tasks. */
export const TASKS_EXPECTED = resolve(DATA_FOLDER, 'tasks-expected.json');
/** The drug of each well of the spike, as the explorer joins it: two drugs of one image in one text. */
export const SPIKE_DRUGS = { A01: 'DMSO', A02: 'drug A, drug B' };
