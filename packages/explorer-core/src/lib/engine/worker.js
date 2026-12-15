// The engine in a Web Worker, so that the page stays responsive: it opens a table,
// holds one column for each column that the view uses and nothing else, and answers
// each view with what the plots draw. The work itself is in core.js.
//
// Messages in:  { id, type: 'open', spec } | { id, type: 'view', view } |
//               { id, type: 'export', view, names, format } | { id, type: 'row', index, names }
// Messages out: { id, type: 'progress', done, total } | { id, type: 'done', result }
//               | { id, type: 'error', message }
import { isText, valueAt } from '../tables/columns.js';
import { openTable } from '../tables/index.js';
import { applyFilters, byCategory, byWell, filterColumns, histogram, scatter, splitPoints, wellName, wellsOf } from './core.js';
import { exportRows } from './export.js';

/** @type {Awaited<ReturnType<typeof openTable>> | null} */
let table = null;
/** @type {Map<string, import('../tables/columns.js').ColumnData>} */
const held = new Map();
let wells = null;
let wellColumn = null;
// One request at a time: a view that loads columns does not race the next one.
let queue = Promise.resolve();

/** The columns of the file that a view needs. `well` comes from `row` and `column`. */
function needed(view, extra = []) {
	const names = new Set(['row', 'column', ...extra]);
	for (const name of [view.x, view.y, view.hist, view.heat, view.color, view.by]) if (name) names.add(name);
	for (const filter of view.filters ?? []) for (const name of filterColumns(filter)) names.add(name);
	names.delete('well');
	return [...names].filter((name) => table.columns.some((column) => column.name === name));
}

async function load(names) {
	const missing = names.filter((name) => !held.has(name));
	if (missing.length) {
		const data = await table.read(missing);
		for (const [name, column] of Object.entries(data)) held.set(name, column);
		if (missing.includes('row') || missing.includes('column')) {
			wells = null;
			wellColumn = null;
		}
	}
	if (!wells && held.has('row') && held.has('column') && isText(held.get('row'))) {
		wells = wellsOf(held.get('row'), held.get('column'));
	}
	return missing;
}

/** A column by name, `well` included (its text is `A01`). */
function column(name) {
	if (name === 'well') {
		if (!wells) throw new Error('This table has no columns row and column: no wells.');
		if (!wellColumn) {
			const width = wells.columns.length;
			const labels = wells.rows.flatMap((row) => wells.columns.map((c) => wellName(row, c)));
			wellColumn = { codes: wells.id, labels: labels.length ? labels : [], width };
		}
		return wellColumn;
	}
	const data = held.get(name);
	if (!data) throw new Error(`The column ${name} is not loaded.`);
	return data;
}

/** The id of a well from its name (`A01`), or -1. */
function wellIndex(name) {
	if (!wells || !name) return -1;
	const r = wells.rows.indexOf(name.slice(0, -2));
	const c = Number(name.slice(-2)) - 1;
	return r >= 0 && c >= 0 && c < wells.columns.length ? r * wells.columns.length + c : -1;
}

const numeric = (name) => {
	const data = column(name);
	if (isText(data)) throw new Error(`${name} is text: it cannot be drawn on an axis.`);
	return data;
};

async function view(request) {
	const times = {};
	let t = performance.now();
	const names = needed(request);
	const loaded = await load(names);
	// A column that no view uses any more is dropped.
	for (const name of [...held.keys()]) if (!names.includes(name)) held.delete(name);
	times.load = performance.now() - t;
	t = performance.now();
	const { mask, steps, kept } = applyFilters(table.rows, request.filters ?? [], column);
	times.filter = performance.now() - t;
	t = performance.now();
	const well = wellIndex(request.well);
	const plot = request.x && request.y ? scatter(numeric(request.x), numeric(request.y), mask, { wellId: wells?.id ?? null, well }) : null;
	// A colour by condition: the kept points in one part for each value.
	if (plot?.mode === 'points' && request.color) {
		const parts = splitPoints(numeric(request.x), numeric(request.y), mask, column(request.color));
		plot.parts = parts;
		// Every value of the condition, filtered out or not, in order: a colour follows
		// its value, so a filter does not paint the others again.
		const labels = [...column(request.color).labels].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
		plot.colour = { column: request.color, drawn: parts !== null, labels };
	}
	times.scatter = performance.now() - t;
	t = performance.now();
	const hist = request.hist ? histogram(numeric(request.hist), mask) : null;
	times.histogram = performance.now() - t;
	t = performance.now();
	const plate = wells ? byWell(wells, request.stat === 'count' || !request.heat ? null : numeric(request.heat), mask, request.stat ?? 'mean') : null;
	times.plate = performance.now() - t;
	t = performance.now();
	// The table by condition: the feature of the heatmap, by the values of a condition.
	const groups = request.by ? { column: request.by, feature: request.heat, stat: request.stat ?? 'mean', rows: byCategory(column(request.by), request.stat === 'count' || !request.heat ? null : numeric(request.heat), mask, request.stat ?? 'mean') } : null;
	times.groups = performance.now() - t;
	const transfer = [];
	if (plot) {
		for (const part of [plot.kept, plot.out, plot.selected, ...(plot.parts ?? [])]) if (part?.x) transfer.push(part.x.buffer, part.y.buffer, part.index.buffer);
		if (plot.density) transfer.push(plot.density.z.buffer);
	}
	return {
		result: { rows: table.rows, kept, steps, scatter: plot, histogram: hist, plate, groups, loaded: [...held.keys()], fetched: loaded, times },
		transfer
	};
}

/** The values of one row in some columns: the ones that find its object, and the features. */
async function rowOf({ index, names }) {
	if (!Number.isInteger(index) || index < 0 || index >= table.rows) throw new Error(`This table has no row ${index}.`);
	// A column of the list, or what a row carries beside them (the path of its image).
	const wanted = names.filter((name) => table.columns.some((one) => one.name === name) || table.carried?.includes(name));
	const missing = wanted.filter((name) => !held.has(name));
	// Read here, and not held: the next view keeps only the columns that it uses.
	const read = missing.length ? await table.read(missing) : {};
	const values = {};
	for (const name of wanted) {
		const value = valueAt(held.get(name) ?? read[name], index);
		values[name] = typeof value === 'number' && Number.isNaN(value) ? null : value;
	}
	return { result: { index, values }, transfer: [] };
}

async function exportView(request) {
	const names = request.names.filter((name) => name === 'well' || table.columns.some((one) => one.name === name));
	await load(needed(request.view, names.filter((name) => name !== 'well')));
	const { mask } = applyFilters(table.rows, request.view.filters ?? [], column);
	const columns = Object.fromEntries(names.map((name) => [name, column(name)]));
	if (columns.well) columns.well = { codes: columns.well.codes, labels: columns.well.labels };
	const out = exportRows(request.format, names, columns, mask);
	return { result: out, transfer: typeof out.data === 'string' ? [] : [out.data] };
}

self.onmessage = ({ data: request }) => {
	queue = queue.then(async () => {
		const { id } = request;
		try {
			let answer;
			if (request.type === 'open') {
				held.clear();
				wells = null;
				wellColumn = null;
				table = null;
				table = await openTable({
					...request.spec,
					onProgress: (done, total) => self.postMessage({ id, type: 'progress', done, total })
				});
				answer = {
					result: { rows: table.rows, columns: table.columns, parts: table.parts ?? 1, conditions: table.conditions ?? [], several: table.several ?? [] },
					transfer: []
				};
			} else if (!table) throw new Error('No table is open.');
			else if (request.type === 'view') answer = await view(request.view);
			else if (request.type === 'export') answer = await exportView(request);
			else if (request.type === 'row') answer = await rowOf(request);
			else throw new Error(`Unknown request ${request.type}`);
			self.postMessage({ id, type: 'done', result: answer.result }, answer.transfer);
		} catch (error) {
			self.postMessage({ id, type: 'error', message: error?.message ?? String(error) });
		}
	});
};
