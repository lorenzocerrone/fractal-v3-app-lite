// The view of the explorer: which table, which plots, which filters. A small document
// that goes in the URL (src/lib/fragment.js), so a view is saved and shared as a link.
//
//   { x, y, hist, heat, stat: 'mean' | 'median' | 'count', filters: [...], well }
//
// And what links the catalogue to the table reader: the tables a user can explore,
// and the spec of each for src/lib/tables.
import { groupTables } from './catalogue/tables.js';
import { KEYS } from './tables/index.js';

/**
 * The feature tables of a catalogue that the explorer reads: each plate table, and
 * each name of image tables (all the images of the node, joined).
 */
export function explorable(catalogue) {
	return groupTables(catalogue.tables.filter((table) => table.explorable && table.level !== 'well')).flatMap((group) =>
		group.level === 'image'
			? [{ key: `images:${group.name}`, name: group.name, level: 'image', format: group.format, count: group.tables.length }]
			: group.tables.map((table) => ({ key: table.path, name: table.name, level: table.level, format: table.format, count: 1 }))
	);
}

/** The key of a table to explore from a group of the catalogue. */
export const exploreKey = (group) => (group.level === 'image' ? `images:${group.name}` : group.tables[0].path);

/**
 * What the table reader needs of a table record (tables/one.js): its path, format and
 * attributes, and its Zarr format when the catalogue gives one (2 for OME-Zarr 0.4).
 */
const tableRef = (table) => ({
	path: table.path,
	format: table.format,
	attributes: table.attributes,
	...(table.zarrFormat ? { zarrFormat: table.zarrFormat } : {})
});

/**
 * The spec of the table reader for a key of `explorable`: the source and the tables,
 * each image table with the path of its image and, for an image of a well of the
 * catalogue, its place (row, column, path in the well).
 */
export function tableSpec(catalogue, key) {
	const wells = new Map(catalogue.wells.map((well) => [well.path, well]));
	if (key.startsWith('images:')) {
		const name = key.slice('images:'.length);
		const tables = catalogue.tables
			.filter((table) => table.level === 'image' && table.name === name && table.explorable)
			.map((table) => {
				const image = table.parent;
				const well = wells.get(image.split('/').slice(0, -1).join('/'));
				return {
					...tableRef(table),
					image,
					place: well ? { row: well.row, column: well.column, path_in_well: image.split('/').at(-1) } : undefined
				};
			});
		if (!tables.length) throw new Error(`No feature table ${name} in the images of this node.`);
		return { source: catalogue.source, tables, conditions: conditionTables(catalogue) };
	}
	const table = catalogue.tables.find((one) => one.path === key);
	if (!table) throw new Error(`No table ${key} in this node.`);
	if (!table.explorable) throw new Error(`${key} is not a feature table that the explorer reads.`);
	return {
		source: catalogue.source,
		tables: [tableRef(table)],
		conditions: conditionTables(catalogue)
	};
}

/**
 * The condition tables of the images (ngio type `condition_table`, in any format the
 * reader knows: CSV as a converter writes it, AnnData or Parquet), each with the place
 * of its image.
 */
export function conditionTables(catalogue) {
	const wells = new Map(catalogue.wells.map((well) => [well.path, well]));
	return catalogue.tables
		.filter((table) => table.level === 'image' && table.type === 'condition_table' && CONDITION_FORMATS.includes(table.format))
		.flatMap((table) => {
			const image = table.parent;
			const well = wells.get(image.split('/').slice(0, -1).join('/'));
			return well ? [{ ...tableRef(table), place: { row: well.row, column: well.column, path_in_well: image.split('/').at(-1) } }] : [];
		});
}

const CONDITION_FORMATS = ['CSV', 'AnnData', 'Parquet'];

/** The columns that are features: numbers that are not keys nor the index. */
export function features(columns, indexKey = 'label') {
	return columns.filter((column) => column.kind === 'number' && !KEYS.includes(column.name) && column.name !== indexKey).map((column) => column.name);
}

/** The columns that are conditions of the images (tables/conditions.js). */
export const conditionNames = (columns) => columns.filter((column) => column.where === 'condition').map((column) => column.name);

/** A view with every part it needs: the plots of the first features by default. */
export function completeView(view, columns, indexKey) {
	const names = features(columns, indexKey);
	const conditions = conditionNames(columns);
	const pick = (name, fallback) => (name && names.includes(name) ? name : fallback);
	const x = pick(view?.x, names[0] ?? null);
	const y = pick(view?.y, names[1] ?? names[0] ?? null);
	const known = new Set(columns.map((column) => column.name).concat('well'));
	const filters = (Array.isArray(view?.filters) ? view.filters : []).filter((filter) =>
		filter.kind === 'polygon' ? known.has(filter.x) && known.has(filter.y) : known.has(filter.column)
	);
	return {
		x,
		y,
		hist: pick(view?.hist, x),
		heat: pick(view?.heat, x),
		stat: ['mean', 'median', 'count'].includes(view?.stat) ? view.stat : 'mean',
		// The conditions, only for a table that has some: the table by condition shows
		// the first one; no colour by default.
		...(conditions.length
			? { by: conditions.includes(view?.by) ? view.by : conditions[0], color: conditions.includes(view?.color) ? view.color : null }
			: {}),
		filters,
		well: typeof view?.well === 'string' ? view.well : null,
		// The object in the viewer: a row of the table, from a click on its point.
		...(Number.isInteger(view?.object) && view.object >= 0 ? { object: view.object } : {})
	};
}

const round = (value) => (value === null || value === undefined ? '…' : Number(value.toPrecision(4)));

/** What a filter says, for a person. */
export function filterText(filter) {
	if (filter.kind === 'range') return `${round(filter.min)} ≤ ${filter.column} ≤ ${round(filter.max)}`;
	if (filter.kind === 'values') {
		const shown = filter.values.length > 6 ? `${filter.values.slice(0, 6).join(', ')}, … (${filter.values.length})` : filter.values.join(', ');
		return `${filter.column} ${filter.exclude ? 'not in' : 'in'} {${shown}}`;
	}
	return `lasso on ${filter.x} × ${filter.y} (${filter.points.length} points)`;
}

/** The wells on the edge of a plate: the first and last row and column. */
export function edgeWells(rows, columns) {
	const out = [];
	rows.forEach((row, r) =>
		columns.forEach((column, c) => {
			if (r === 0 || r === rows.length - 1 || c === 0 || c === columns.length - 1) out.push(`${row}${String(column).padStart(2, '0')}`);
		})
	);
	return out;
}
