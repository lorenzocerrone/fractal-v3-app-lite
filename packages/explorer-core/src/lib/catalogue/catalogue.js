// The catalogue: what an app gives the core about a dataset. Each app has its own
// reader of the metadata (Fractal v3 and OME-Zarr 0.5 in fractal-explorer), and each
// answers with these records, in the shape of the node records of the Fractal
// specification (docs/node.md of fractal-v3-spec). The core reads only these: it knows
// no OME-Zarr version and no Fractal block of its own.
//
// An app's reader is a function
//   openCatalogue({ source, node, fetch, signal, concurrency, onProgress }) → Catalogue
// that reads JSON only, and gives an error with a text for the user (http.js,
// ReadError) when the data is not what it reads.

/**
 * @typedef {object} NodeRecord
 * @property {string} path    relative to the dataset; '' for the dataset
 * @property {string} type    the role of the node: plate, well, image, label, table
 * @property {string} name
 * @property {string | null} parent the path of the parent, or null at the top
 * @property {Record<string, any> | null} fractal the Fractal block, or null with none
 * @property {Task} task      the task that wrote the node, from its provenance
 */

/**
 * @typedef {object} Task
 * @property {string} label       `package name` for the page, or '' with no provenance
 * @property {string} package
 * @property {string} name
 * @property {string} version
 * @property {Record<string, any>} parameters
 * @property {string | null} scan the id of the scan, for a node of a probe
 */

/**
 * @typedef {NodeRecord & import('./tables.js').TableKind & { level: string, attributes: Record<string, any>, fresh?: import('./freshness.js').Freshness | null, zarrFormat?: 2 | 3 }} TableRecord
 *   `zarrFormat`: of the group of the table, 3 when not given (an AnnData table in 2 is
 *   read with the openers of Zarr v2)
 * @typedef {NodeRecord & { plate: string, rows: string[], columns: string[], wells: string[] }} PlateRecord
 * @typedef {NodeRecord & { row: string, column: string, images: string[] }} WellRecord
 * @typedef {NodeRecord & { labels: string[], axes: string[] }} ImageRecord
 */

/**
 * What the data of a catalogue can say. With `provenance`, the nodes carry the task
 * that wrote them; with `freshness`, a table made from other tables says whether it is
 * still their join (`TableRecord.fresh`).
 * @typedef {object} Capabilities
 * @property {boolean} provenance
 * @property {boolean} freshness
 */

/**
 * @typedef {object} Catalogue
 * @property {string} source
 * @property {string} node          the node that was opened; '' for the dataset
 * @property {{ name: string, version: string } | null} dataset
 * @property {PlateRecord[]} plates
 * @property {WellRecord[]} wells
 * @property {ImageRecord[]} images
 * @property {TableRecord[]} tables
 * @property {number} reads         the documents read
 * @property {Capabilities} capabilities
 */

export {};
