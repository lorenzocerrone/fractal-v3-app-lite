// The small picture of an image or of a label: what the page reads of an OME-Zarr
// node, and how it draws it. The page reads the coarsest level of the pyramid, as the
// viewer does when it opens, and one plane of it. Pure functions, with tests for
// `node --test`; the reads are in `read.js`.

/**
 * The most pixels of the plane of the coarsest level that the page reads (open point
 * 2 of the plan of the centre pane). A pyramid of two levels of a large image has a
 * large coarsest level: above this, the page reads nothing and says so. 2048 × 2048
 * is 8 MB at 16 bits, a fraction of a second from the disk of the machine.
 */
export const LIMIT = 2048 * 2048;

/** The multiscales of the attributes of a group: OME-Zarr 0.5 (`ome`) or 0.4. */
export function multiscalesOf(attrs) {
	const found = attrs?.ome?.multiscales ?? attrs?.multiscales;
	return Array.isArray(found) && found.length && Array.isArray(found[0]?.datasets) && found[0].datasets.length
		? found[0]
		: null;
}

/** The channels of the attributes (`omero`), or an empty list. */
export function channelsOf(attrs) {
	const found = attrs?.ome?.omero?.channels ?? attrs?.omero?.channels;
	return Array.isArray(found) ? found : [];
}

/** The paths of the finest and of the coarsest level of a multiscale. */
export function levelsOf(multiscale) {
	const datasets = multiscale.datasets;
	return { finest: String(datasets[0].path), coarsest: String(datasets.at(-1).path), count: datasets.length };
}

/**
 * Where the axes are in an array of `rank` dimensions: `{ y, x, c, z, t }`, each an
 * index or -1. From the names of the axes of the multiscale; with no names, the last
 * two are y and x.
 */
export function axesOf(multiscale, rank) {
	const names = (multiscale?.axes ?? []).map((one) => (typeof one === 'string' ? one : one?.name));
	const at = (name) => (names.length === rank ? names.indexOf(name) : -1);
	const found = { t: at('t'), c: at('c'), z: at('z'), y: at('y'), x: at('x') };
	if (found.y < 0 || found.x < 0) Object.assign(found, { y: rank - 2, x: rank - 1 });
	return found;
}

/** The height and the width of the plane of an array of this shape. */
export function planeOf(shape, axes) {
	return { height: shape[axes.y] ?? 1, width: shape[axes.x] ?? 1 };
}

/** Whether a plane is too large for the preview. */
export const tooLarge = ({ height, width }, limit = LIMIT) => height * width > limit;

/**
 * The selection of one plane, for `zarr.get`: the first time point, the channel
 * `channel`, the middle plane of z, all of y and x.
 */
export function selectionOf(shape, axes, channel = 0) {
	return shape.map((size, at) => {
		if (at === axes.y || at === axes.x) return null;
		if (at === axes.c) return Math.min(channel, size - 1);
		if (at === axes.z) return Math.floor(size / 2);
		return 0;
	});
}

/** The channel to show: the first that the attributes say is active, else the first. */
export function channelOf(channels) {
	const at = channels.findIndex((one) => one?.active !== false);
	return at < 0 ? 0 : at;
}

/**
 * The range of values that goes from black to white: the window of the channel when
 * the attributes have one, else the values of the plane from the 0.5th to the 99.5th
 * percentile, on a sample of them.
 */
export function rangeOf(values, channel = null) {
	const window = channel?.window;
	if (window && Number.isFinite(window.start) && Number.isFinite(window.end) && window.end > window.start) {
		return [window.start, window.end];
	}
	const step = Math.max(1, Math.floor(values.length / 20000));
	const sample = [];
	for (let at = 0; at < values.length; at += step) {
		const value = Number(values[at]);
		if (Number.isFinite(value)) sample.push(value);
	}
	if (!sample.length) return [0, 1];
	sample.sort((a, b) => a - b);
	const low = sample[Math.floor((sample.length - 1) * 0.005)];
	const high = sample[Math.ceil((sample.length - 1) * 0.995)];
	return high > low ? [low, high] : [low, low + 1];
}

/** The grey of each value of a plane, in RGBA, from black at `low` to white at `high`. */
export function greys(values, [low, high], pixels = new Uint8ClampedArray(values.length * 4)) {
	const scale = 255 / (high - low);
	for (let at = 0; at < values.length; at++) {
		const grey = (Number(values[at]) - low) * scale;
		pixels[4 * at] = pixels[4 * at + 1] = pixels[4 * at + 2] = grey;
		pixels[4 * at + 3] = 255;
	}
	return pixels;
}

/**
 * The objects of a label in RGBA, over a transparent ground: the edge of each object
 * in `colour` (`[r, g, b]`), its inside in the same colour, faint. A pixel is of the
 * edge when a neighbour (left, right, up, down) is of another object or of none.
 */
export function outlines(values, width, height, colour) {
	const pixels = new Uint8ClampedArray(width * height * 4);
	const [r, g, b] = colour;
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			const at = y * width + x;
			const value = values[at];
			if (!value) continue;
			const edge =
				x === 0 ||
				y === 0 ||
				x === width - 1 ||
				y === height - 1 ||
				values[at - 1] !== value ||
				values[at + 1] !== value ||
				values[at - width] !== value ||
				values[at + width] !== value;
			pixels[4 * at] = r;
			pixels[4 * at + 1] = g;
			pixels[4 * at + 2] = b;
			pixels[4 * at + 3] = edge ? 255 : 70;
		}
	}
	return pixels;
}

/** `[r, g, b]` of a colour of the page in `#rrggbb` or `#rgb`, or null. */
export function rgbOf(text) {
	const found = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(text ?? '').trim());
	if (!found) return null;
	const hex = found[1].length === 3 ? [...found[1]].map((one) => one + one).join('') : found[1];
	return [0, 2, 4].map((at) => parseInt(hex.slice(at, at + 2), 16));
}

/**
 * The image that a label is of, by the place of the label: `<image>/labels/<name>`,
 * as the viewer finds it. `parent`: the record that holds the label. Null when the
 * label is somewhere else, or its image has no data.
 */
export function imageOfLabel(node, parent) {
	if (node?.type !== 'label' || parent?.type !== 'image' || parent.state === 'no_data') return null;
	const start = `${parent.path}/labels/`;
	const name = node.path.startsWith(start) ? node.path.slice(start.length) : '';
	return name && !name.includes('/') ? parent.path : null;
}

/**
 * How many times a label is drawn larger than its plane, so that the edge of an
 * object is a thin line on the screen and not a pixel of the level: up to `size`
 * pixels on its longer side.
 */
export const factorOf = ({ height, width }, size = 400) => Math.max(1, Math.floor(size / Math.max(height, width)));

/** The values of a plane, each one `factor` × `factor` times. */
export function enlarge(values, width, height, factor) {
	if (factor === 1) return values;
	const out = new values.constructor(width * factor * height * factor);
	const wide = width * factor;
	for (let y = 0; y < height; y++) {
		const row = new values.constructor(wide);
		for (let x = 0; x < width; x++) row.fill(values[y * width + x], x * factor, (x + 1) * factor);
		for (let k = 0; k < factor; k++) out.set(row, (y * factor + k) * wide);
	}
	return out;
}
