// The plots: what the engine computes, drawn with Plotly.js. This is the only module
// that knows Plotly, so another library, or plots of our own, can replace it later.
//
// Each function draws into an element, again on each call (Plotly.react), and calls
// back with what the user selected: a polygon from the lasso of the scatter plot, a
// range from the histogram, a well from the heatmap. The page makes filters of them.
import Plotly from './plotly.js';

const KEPT = '#1757ac';
const OUT = '#cfd4db';
const SELECTED = '#e8590c';
// The colours of the values of a condition, in this order: the categorical palette of
// the dataviz reference (8 slots, checked for colour blindness on white). The rows
// with no value are grey. With colours, the selected well is a dark ring: orange is
// slot 2.
export const CATEGORIES = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];
const MISSING = '#9aa1ab';
const RING = '#191919';
const FONT = { family: 'Inter, system-ui, sans-serif', size: 12, color: '#191919' };
const CONFIG = { displaylogo: false, responsive: true, modeBarButtonsToRemove: ['toImage', 'autoScale2d'] };

const layout = (extra) => ({
	font: FONT,
	margin: { l: 56, r: 12, t: 8, b: 44 },
	paper_bgcolor: '#fff',
	plot_bgcolor: '#fff',
	showlegend: false,
	uirevision: 'keep',
	...extra
});

/** Set the handler of a Plotly event once, so a redraw does not add another. */
function handle(element, event, callback) {
	element.__handlers ??= {};
	if (!element.__handlers[event]) element.on(event, (data) => element.__handlers[event]?.(data));
	element.__handlers[event] = callback;
}

/**
 * The scatter plot of two features: the kept points, the filtered-out points, and the
 * points of the selected well; or the density of the kept rows when they are too many.
 * The lasso calls `onLasso(points)` with the polygon in the units of the axes; a click
 * on a point calls `onPoint(row)` with the row of the table. `marked`, `{ x, y }`, is the
 * point of the object that the viewer shows: a ring.
 */
export async function drawScatter(element, data, { x, y, onLasso, onPoint = null, marked = null, colours = null }) {
	const traces = [];
	if (data.mode === 'density') {
		const { z, bins, x0, y0, wx, wy } = data.density;
		const rows = Array.from({ length: bins }, (_, r) => Array.from(z.subarray(r * bins, (r + 1) * bins), (v) => (v > 0 ? v : null)));
		traces.push({
			type: 'heatmap',
			x0: x0 + wx / 2,
			dx: wx,
			y0: y0 + wy / 2,
			dy: wy,
			z: rows,
			colorscale: 'Blues',
			showscale: false,
			hovertemplate: `${x} %{x:.3g}<br>${y} %{y:.3g}<br>%{z} rows<extra></extra>`
		});
		// The lasso needs a trace that can be selected: four invisible corners.
		traces.push({
			type: 'scattergl',
			mode: 'markers',
			x: [data.range.x[0], data.range.x[1], data.range.x[0], data.range.x[1]],
			y: [data.range.y[0], data.range.y[0], data.range.y[1], data.range.y[1]],
			marker: { opacity: 0 },
			hoverinfo: 'skip'
		});
	} else {
		if (data.out) traces.push({ ...points(data.out, OUT, 'filtered out', x, y), showlegend: !!data.parts });
		if (data.parts) {
			for (const part of data.parts) traces.push(points(part, colours?.[part.label] ?? MISSING, part.label, x, y));
		} else traces.push(points(data.kept, KEPT, 'kept', x, y));
	}
	if (data.selected) {
		const ring = data.parts ? { marker: { color: 'rgba(0,0,0,0)', size: 7, line: { color: RING, width: 1.5 } } } : {};
		traces.push({ ...points(data.selected, SELECTED, 'selected well', x, y, 5), ...ring });
	}
	if (marked && Number.isFinite(marked.x) && Number.isFinite(marked.y)) {
		traces.push({
			type: 'scatter',
			mode: 'markers',
			name: 'in the viewer',
			x: [marked.x],
			y: [marked.y],
			marker: { color: 'rgba(0,0,0,0)', size: 14, line: { color: RING, width: 2 } },
			hoverinfo: 'skip',
			showlegend: false
		});
	}
	// The row of each point of each trace, for a click.
	// Kept beside the traces: Plotly would compare a key that it does not know on each draw.
	element.__rows = traces.map((trace) => trace.index ?? null);
	for (const trace of traces) delete trace.index;
	await Plotly.react(
		element,
		traces,
		layout({
			dragmode: 'lasso',
			// With colours by condition, a legend names each one: colour is not alone.
			showlegend: !!data.parts,
			legend: { orientation: 'h', y: -0.18, font: { size: 11 } },
			xaxis: { title: { text: x }, range: pad(data.range.x), zeroline: false, gridcolor: '#eef0f3' },
			yaxis: { title: { text: y }, range: pad(data.range.y), zeroline: false, gridcolor: '#eef0f3' }
		}),
		CONFIG
	);
	handle(element, 'plotly_click', (event) => {
		const point = event?.points?.[0];
		const row = point ? element.__rows?.[point.curveNumber]?.[point.pointNumber ?? point.pointIndex] : undefined;
		if (row !== undefined && row !== null) onPoint?.(row);
	});
	handle(element, 'plotly_selected', (event) => {
		const lasso = event?.lassoPoints;
		if (lasso?.x?.length > 2) onLasso(lasso.x.map((px, i) => [px, lasso.y[i]]));
		else if (event?.range) {
			const [[ax, bx], [ay, by]] = [event.range.x, event.range.y];
			onLasso([
				[ax, ay],
				[bx, ay],
				[bx, by],
				[ax, by]
			]);
		}
	});
}

const pad = ([min, max]) => {
	const margin = (max - min) * 0.03 || 1;
	return [min - margin, max + margin];
};

function points(part, color, name, x, y, size = 3) {
	return {
		type: 'scattergl',
		mode: 'markers',
		name,
		x: part.x,
		y: part.y,
		index: part.index,
		marker: { color, size },
		hovertemplate: `${x} %{x:.4g}<br>${y} %{y:.4g}<extra>${name}</extra>`
	};
}

/**
 * The histogram of a feature: all rows in grey, the kept rows in blue. A drag along
 * the axis calls `onRange(min, max)`.
 */
export async function drawHistogram(element, data, { column, onRange }) {
	const centers = data.kept.map((_, b) => (data.edges[b] + data.edges[b + 1]) / 2);
	const width = data.edges[1] - data.edges[0];
	const bar = (counts, color, name) => ({
		type: 'bar',
		name,
		x: centers,
		y: counts,
		width,
		marker: { color },
		hovertemplate: `${column} %{x:.4g}<br>%{y} rows<extra>${name}</extra>`
	});
	await Plotly.react(
		element,
		[bar(data.all, OUT, 'all rows'), bar(data.kept, KEPT, 'kept')],
		layout({
			barmode: 'overlay',
			bargap: 0,
			dragmode: 'select',
			selectdirection: 'h',
			xaxis: { title: { text: column }, gridcolor: '#eef0f3' },
			yaxis: { title: { text: 'rows' }, gridcolor: '#eef0f3' }
		}),
		CONFIG
	);
	handle(element, 'plotly_selected', (event) => {
		const range = event?.range?.x;
		if (range) onRange(Math.min(...range), Math.max(...range));
	});
}

/**
 * The plate: one cell for each well, the statistic of the kept rows. A click on a well
 * calls `onWell(name)`.
 */
export async function drawHeatmap(element, data, { label, selected, onWell }) {
	const names = data.rows.map((row) => data.columns.map((column) => `${row}${String(column).padStart(2, '0')}`));
	const traces = [
		{
			type: 'heatmap',
			z: data.values,
			x: data.columns.map(String),
			y: data.rows,
			customdata: data.rows.map((_, r) => data.columns.map((_, c) => [names[r][c], data.counts[r][c]])),
			colorscale: 'Viridis',
			xgap: 2,
			ygap: 2,
			hoverongaps: false,
			colorbar: { title: { text: label, side: 'right' }, thickness: 12 },
			hovertemplate: `%{customdata[0]}<br>${label} %{z:.4g}<br>%{customdata[1]} rows kept<extra></extra>`
		}
	];
	const shapes = [];
	if (selected) {
		const r = data.rows.indexOf(selected.slice(0, -2));
		const c = data.columns.indexOf(Number(selected.slice(-2)));
		if (r >= 0 && c >= 0) {
			shapes.push({ type: 'rect', x0: c - 0.5, x1: c + 0.5, y0: r - 0.5, y1: r + 0.5, line: { color: SELECTED, width: 3 } });
		}
	}
	await Plotly.react(
		element,
		traces,
		layout({
			margin: { l: 36, r: 12, t: 30, b: 8 },
			xaxis: { type: 'category', side: 'top', fixedrange: true },
			yaxis: { type: 'category', autorange: 'reversed', fixedrange: true },
			shapes
		}),
		{ ...CONFIG, displayModeBar: false }
	);
	handle(element, 'plotly_click', (event) => {
		const point = event?.points?.[0];
		if (point) onWell(`${point.y}${String(point.x).padStart(2, '0')}`);
	});
}

/** Free an element that a plot used. */
export function clearPlot(element) {
	if (element) Plotly.purge(element);
}
