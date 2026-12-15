// What a table is, from the attributes of its group alone. The ngio table
// specification is the source of truth (https://biovisioncenter.github.io/ngio/stable/
// table_specs/overview/): `type`, `backend`, `index_key` and `region`; and the tables of
// Fractal v2, which ngio reads too (`fractal_table_version`, AnnData). The explorer
// adds no convention of its own: a table that does not follow the specification is
// listed, and marked as such.

/** The types of the ngio specification, and the word the page shows for each. */
export const NGIO_KINDS = {
	roi_table: 'ROI',
	masking_roi_table: 'masking ROI',
	feature_table: 'feature',
	condition_table: 'condition',
	generic_table: 'generic'
};

const FORMATS = { anndata: 'AnnData', anndata_v1: 'AnnData', parquet: 'Parquet', csv: 'CSV', json: 'JSON' };

/** The formats of a feature table that the explorer reads (`tables/one.js`). */
const READ = ['AnnData', 'Parquet', 'CSV'];

/** The kind of a table that is not an ngio table. */
export const NOT_NGIO = 'not an ngio table';

/**
 * @typedef {object} TableKind
 * @property {boolean} ngio        the table follows the ngio specification
 * @property {string} type         the `type` of the specification, or ''
 * @property {string} kind         what the page shows
 * @property {string} format       AnnData, Parquet, CSV, JSON, or what the table says
 * @property {string | null} region the name of the label the table measures, or null
 * @property {string | null} indexKey
 * @property {boolean} roi         a ROI table, which opens in the ROI viewer
 * @property {boolean} explorable  a feature table that the explorer can read
 * @property {string} note         a short remark for the user, or ''
 */

/**
 * The kind of a table from the attributes of its group, and the role of the node that
 * holds it (`plate`, `well` or `image`).
 *
 * @param {Record<string, any>} attributes
 * @param {string} level
 * @returns {TableKind}
 */
export function describeTable(attributes, level) {
	const type = typeof attributes?.type === 'string' ? attributes.type : '';
	// `backend` and `table_version` are ngio's; `fractal_table_version` is how the tasks
	// of Fractal v2 marked their tables, all in AnnData (`encoding-type: anndata`).
	const marked = 'backend' in attributes || 'table_version' in attributes || 'fractal_table_version' in attributes;
	if (type in NGIO_KINDS && marked) {
		const backend = attributes.backend ?? (attributes['encoding-type'] === 'anndata' ? 'anndata' : undefined);
		const format = FORMATS[backend] ?? String(backend ?? '—');
		let region = regionName(attributes.region);
		let note = '';
		// A table of a plate belongs to no image: its key columns say where each row
		// is. ngio's own path for a plate table can write the region of an image table
		// (docs/explorer.md), so the explorer ignores a region on a plate table.
		if (level === 'plate' && region !== null) {
			note = `its region (${region}) is ignored: a table of a plate belongs to no image`;
			region = null;
		}
		const roi = type === 'roi_table' || type === 'masking_roi_table';
		return {
			ngio: true,
			type,
			kind: NGIO_KINDS[type],
			format,
			region,
			indexKey: typeof attributes.index_key === 'string' ? attributes.index_key : null,
			roi,
			explorable: type === 'feature_table' && READ.includes(format),
			note
		};
	}
	const own = attributes?.table?.version;
	return {
		ngio: false,
		type,
		kind: NOT_NGIO,
		format: typeof own === 'string' ? own : type || '—',
		region: null,
		indexKey: null,
		roi: false,
		explorable: false,
		note: 'the explorer reads only tables that follow the ngio table specification'
	};
}

/** The name of the label of a `region` (`{"path": "../labels/nuclei"}`), or null. */
export function regionName(region) {
	const path = typeof region === 'string' ? region : region?.path;
	if (typeof path !== 'string' || path === '') return null;
	return path.split('/').filter(Boolean).at(-1) ?? null;
}

/**
 * The tables in groups, as the catalogue shows them: one row for the tables of the
 * same name, kind, format, level and task, with the nodes that hold them. So a plate
 * of 384 images with one feature table each is one row, not 384.
 *
 * @template {{ name: string, level: string, kind: string, format: string, region: string | null, task: { label: string }, parent: string }} T
 * @param {T[]} tables
 * @returns {{ key: string, name: string, level: string, kind: string, format: string, regions: string[], task: string, tables: T[] }[]}
 */
export function groupTables(tables) {
	const order = { plate: 0, well: 1, image: 2 };
	/** @type {Map<string, any>} */
	const groups = new Map();
	for (const table of tables) {
		const task = table.task.label;
		const key = [table.level, table.name, table.kind, table.format, task].join('\u0000');
		let group = groups.get(key);
		if (!group) {
			group = { key, name: table.name, level: table.level, kind: table.kind, format: table.format, regions: [], task, tables: [] };
			groups.set(key, group);
		}
		group.tables.push(table);
		if (table.region !== null && !group.regions.includes(table.region)) group.regions.push(table.region);
	}
	return [...groups.values()].sort(
		(a, b) => (order[a.level] ?? 9) - (order[b.level] ?? 9) || a.name.localeCompare(b.name) || a.kind.localeCompare(b.kind)
	);
}
