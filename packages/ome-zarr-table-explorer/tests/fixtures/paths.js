// Where the fixtures of the tests are, in tests/data, which serve.mjs serves.
import { resolve } from 'node:path';

export const DATA_FOLDER = resolve(import.meta.dirname, '../data');
/** The OME-Zarr versions of the plain fixture (tests/fixtures/make_plain_fixture.py). */
export const VERSIONS = ['0.4', '0.5'];
/** The folder of the plain fixture of a version, which holds `plate.zarr`. */
export const plainFolder = (version) => `plain-${version}`;
/** What polars computes from its plate table (explorer-core/testing/expected.py). */
export const plainExpected = (version) => resolve(DATA_FOLDER, `plain-${version}-expected.json`);
/** The drug of each well, as the explorer joins it: two drugs of one image in one text. */
export const DRUGS = { A01: 'DMSO', A02: 'drug A, drug B' };
/** The small copy of a real plate (tests/fixtures/copy_plate.py), and what polars computes from it. */
export const REAL = 'real';
export const REAL_EXPECTED = resolve(DATA_FOLDER, 'real-expected.json');
/** The feature tables joined in the plate table of the copy. */
export const REAL_TABLE = 'nuclei_measurements_apx';
/** The feature of the heatmap, and a filter on it, as polars computes them. */
export const REAL_VIEW = { feature: 'nuclei_Morphology_area', filter: { column: 'nuclei_Morphology_area', min: 2000, max: 5000 } };
/** The object to click: the largest area of an image, and its masking ROI table. */
export const REAL_OBJECT = { row: 'B', column: '03', image: '0', feature: 'nuclei_Morphology_area', masking: 'nuclei_ROI_table' };
