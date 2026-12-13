// The window around the graph (board N): a place `{ k, tx, ty }`, the zoom and the
// shift of the graph in its window, from the drawing of `layout` and the size of the
// window. How it opens, the fit, the zoom at the pointer, the wheel, the step in
// focus brought into view, the names, and the arrows along the edges. Pure
// functions, with tests for `node --test`.

/** The zoom: its range, the factor of a click on + or −, and the zoom at which the
 * names still read (the plan: fitted at 70% or more). */
export const ZOOM = { min: 0.2, max: 2, step: 1.25, read: 0.7 };
/** The names are never drawn under 11 px; their size in the card is 12 px. */
export const NAME = { floor: 11, size: 12 };
/** The room around a frame, in px of the window. */
export const PAD = 16;

// The range holds the zoom of the person, not a fit: a fit shows any graph whole.
// A zoom never goes the wrong way: out of the range, it goes back towards it only.
const clamp = (k, from) =>
	k < from ? Math.max(Math.min(ZOOM.min, from), k) : Math.min(Math.max(ZOOM.max, from), k);

/**
 * The place that shows `box` ([x0, y0, x1, y1] in the graph) in the middle of the
 * window, as large as it fits and no larger than `most`, under the range of the zoom
 * if it must. `view`: `{ width, height,
 * top }`, `top` the room that the controls take at the top of the window.
 */
export function frame(view, box, most = 1) {
	const [x0, y0, x1, y1] = box;
	const w = Math.max(1, x1 - x0);
	const h = Math.max(1, y1 - y0);
	const room = { width: view.width - 2 * PAD, height: view.height - (view.top || 0) - 2 * PAD };
	const k = Math.max(0.001, Math.min(most, room.width / w, room.height / h));
	return {
		k,
		tx: (view.width - w * k) / 2 - x0 * k,
		ty: (view.top || 0) + (view.height - (view.top || 0) - h * k) / 2 - y0 * k
	};
}

/** The whole graph (`{ width, height }` of the drawing), fitted, up to 100%. */
export const fitAll = (view, graph) => frame(view, [0, 0, graph.width, graph.height]);

/** The box of the nodes whose id is in `ids`, or null when there is none. `nodes`:
 * the nodes of the drawing, each with its place; `size`: `{ width, height }` of a
 * card. */
export function boxOf(nodes, ids, size) {
	const some = nodes.filter((node) => ids.has(node.id));
	if (!some.length) return null;
	return [
		Math.min(...some.map((node) => node.x)),
		Math.min(...some.map((node) => node.y)),
		Math.max(...some.map((node) => node.x + size.width)),
		Math.max(...some.map((node) => node.y + size.height))
	];
}

/**
 * How the window opens: fitted when the names still read (`ZOOM.read` or more);
 * if not, at 100% on `again`, the box of the steps that run again; with nothing to
 * run again, fitted.
 */
export function opening(view, graph, again) {
	const fitted = fitAll(view, graph);
	return fitted.k >= ZOOM.read || !again ? fitted : frame(view, again);
}

/** The place zoomed by `factor` at the point (cx, cy) of the window: that point
 * stays under the pointer. */
export function zoomAt(place, factor, cx, cy) {
	const k = clamp(place.k * factor, place.k);
	return { k, tx: cx - ((cx - place.tx) * k) / place.k, ty: cy - ((cy - place.ty) * k) / place.k };
}

/** The place at the zoom `k`, around the middle of the window. */
export const zoomTo = (place, k, view) => zoomAt(place, k / place.k, view.width / 2, view.height / 2);

/**
 * What a wheel does: a mouse wheel zooms at the pointer, and so does a pinch of a
 * trackpad (the browser sends it with `ctrlKey`); two fingers on a trackpad move the
 * graph. A wheel is told from two fingers as board N does: no sideways delta, and a
 * step of lines or of 40 px or more. `event`: `{ deltaX, deltaY, deltaMode, ctrlKey,
 * metaKey }`; (cx, cy): the pointer in the window.
 */
export function wheel(place, event, cx, cy) {
	const pinch = event.ctrlKey || event.metaKey;
	const mouse = !pinch && event.deltaX === 0 && (event.deltaMode !== 0 || Math.abs(event.deltaY) >= 40);
	if (pinch || mouse) return zoomAt(place, Math.exp(-event.deltaY * (pinch ? 0.01 : 0.002)), cx, cy);
	return { ...place, tx: place.tx - event.deltaX, ty: place.ty - event.deltaY };
}

/** The place moved as little as it takes for `box` (in the graph) to be in the
 * window, at the same zoom; a box larger than the window shows its start. */
export function intoView(place, view, box) {
	const [x0, y0, x1, y1] = box.map((value) => value * place.k);
	const top = (view.top || 0) + PAD;
	const shift = (low, high, start, end, now) => {
		if (low + now < start) return start - low;
		if (high + now > end) return Math.max(start - low, end - high);
		return now;
	};
	return {
		...place,
		tx: shift(x0, x1, PAD, view.width - PAD, place.tx),
		ty: shift(y0, y1, top, view.height - PAD, place.ty)
	};
}

/**
 * The names at the zoom `k`. Down to `ZOOM.read` every card has its name, never under
 * 11 px: `lift` is what its size in the card is multiplied by. Under that, the names
 * go (`all` is false), but for the steps that run again, the selected step and the
 * step under the pointer or with the focus: these have their name beside the card,
 * at 11 px.
 */
export function names(k) {
	return { all: k >= ZOOM.read, lift: Math.max(1, NAME.floor / (NAME.size * k)) };
}

/**
 * The node that an arrow goes to from the node `id`, or null. Along the ranks
 * (right and left for a graph that goes to the right; down and up for one that goes
 * down), an arrow goes along an edge: to the next step that reads this one, or to
 * the one before that it reads, the nearest across. Across the ranks, to the
 * neighbour in the same rank. `drawn`: the drawing of `layout`, its nodes with
 * their place.
 */
export function along(drawn, id, key, direction = 'right') {
	const right = direction === 'right';
	const keys = right
		? { ArrowRight: 'next', ArrowLeft: 'back', ArrowDown: 'after', ArrowUp: 'before' }
		: { ArrowDown: 'next', ArrowUp: 'back', ArrowRight: 'after', ArrowLeft: 'before' };
	const move = keys[key];
	const from = drawn.nodes.find((node) => node.id === id);
	if (!move || !from) return null;
	const acrossOf = (node) => (right ? node.y : node.x);
	const alongOf = (node) => (right ? node.x : node.y);
	const nearest = (some) =>
		some.sort((a, b) => Math.abs(acrossOf(a) - acrossOf(from)) - Math.abs(acrossOf(b) - acrossOf(from)))[0]?.id ?? null;
	const byId = new Map(drawn.nodes.map((node) => [node.id, node]));
	if (move === 'next') return nearest(drawn.edges.filter((edge) => edge.from === id).map((edge) => byId.get(edge.to)));
	if (move === 'back') return nearest(drawn.edges.filter((edge) => edge.to === id).map((edge) => byId.get(edge.from)));
	const rank = drawn.nodes
		.filter((node) => alongOf(node) === alongOf(from))
		.sort((a, b) => acrossOf(a) - acrossOf(b));
	const at = rank.indexOf(from);
	return rank[move === 'after' ? at + 1 : at - 1]?.id ?? null;
}

/** The largest size of the small map, in px. */
export const MAP = { width: 168, height: 112 };

/**
 * The small map (board N): the whole graph at `scale`, in a box of `width` ×
 * `height`, and the window on it (`window`: x, y, w, h), from the place and the size
 * of the window. The window can go past the map: the map cuts it. `whole`: the
 * window holds the whole graph.
 */
export function mapOf(graph, place, view) {
	const scale = Math.min(MAP.width / Math.max(1, graph.width), MAP.height / Math.max(1, graph.height));
	const window = {
		x: (-place.tx / place.k) * scale,
		y: (-place.ty / place.k) * scale,
		w: (view.width / place.k) * scale,
		h: (view.height / place.k) * scale
	};
	const width = graph.width * scale;
	const height = graph.height * scale;
	const near = 0.5;
	return {
		scale,
		width,
		height,
		window,
		// The whole graph is in the window: the map has nothing to add.
		whole: window.x <= near && window.y <= near && window.x + window.w >= width - near && window.y + window.h >= height - near
	};
}
