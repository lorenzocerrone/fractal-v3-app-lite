// What the viewer in the page works out before it draws: the address of a file,
// the level of a pyramid to read, the channels, the colours of a label, and the
// wells of a plate. Pure functions, with tests for `node --test`.

export const VIEWABLE = ['plate', 'well', 'image', 'label'];
export const MOST = 1024; // the viewer reads a level with at most this many pixels on a side

/**
 * A path as a part of an address: each of its parts quoted, so a `#`, a `?` or a
 * space in a name stays in the name.
 */
export const quoted = (path) => path.split('/').map(encodeURIComponent).join('/');

/** The version of Zarr that an OME-Zarr version is written in, or null when it is not known. */
export const zarrOf = (version) => (version === '0.5' ? 3 : /^0\.[1-4]$/.test(version || '') ? 2 : null);

/**
 * The image that a group of OME-Zarr describes: its first multiscale and its
 * `omero` block. `attributes` are those of the group, of version 0.5 (under `ome`)
 * or of an older one. An image of the first versions names no axis: it has five.
 */
export function imageOf(attributes, dimensions) {
	const found = attributes?.ome ?? attributes ?? {};
	const multiscale = found.multiscales?.[0];
	if (!multiscale?.datasets?.length) throw new Error('its metadata describes no image (no "multiscales")');
	const axes = multiscale.axes?.length
		? multiscale.axes.map((one) => (typeof one === 'string' ? { name: one } : one))
		: ['t', 'c', 'z', 'y', 'x'].slice(-dimensions).map((name) => ({ name }));
	return { multiscale: { ...multiscale, axes }, omero: found.omero ?? null, paths: multiscale.datasets.map((one) => String(one.path)) };
}

/** What the viewer shows for a node, or why it shows nothing. */
export function viewOf(node) {
	if (!node || node.ghost) return { kind: null, why: 'The node does not exist yet.' };
	if (!VIEWABLE.includes(node.type)) return { kind: null, why: '' };
	if (node.state === 'no_data') return { kind: null, why: 'The data of this node was removed: nothing to show.' };
	return { kind: node.type === 'plate' || node.type === 'well' ? 'grid' : 'image', why: '' };
}

/** The names of the axes of a multiscale, in lower case. */
export const axesOf = (multiscale) => (multiscale?.axes || []).map((one) => String(one.name).toLowerCase());

/** The size of an axis in a shape, or 1 when the image has no such axis. */
export function sizeOf(axes, shape, name) {
	const at = axes.indexOf(name);
	return at < 0 ? 1 : (shape?.[at] ?? 1);
}

/**
 * The level to read: the first one, from the finest, whose plane has at most `most`
 * pixels on each side. The last level when none is that small. `shapes` holds the
 * shape of each level, the finest first.
 */
export function levelFor(axes, shapes, most = MOST) {
	if (!shapes?.length) return 0;
	const at = shapes.findIndex((shape) => Math.max(sizeOf(axes, shape, 'y'), sizeOf(axes, shape, 'x')) <= most);
	return at < 0 ? shapes.length - 1 : at;
}

/** The level of `shapes` whose plane is nearest to a plane of `width` pixels. */
export function nearestLevel(axes, shapes, width) {
	if (!shapes?.length) return 0;
	let best = 0;
	for (let at = 1; at < shapes.length; at++) {
		const now = Math.abs(sizeOf(axes, shapes[at], 'x') - width);
		if (now < Math.abs(sizeOf(axes, shapes[best], 'x') - width)) best = at;
	}
	return best;
}

/** The plane of one image that goes with plane `index` of another, with `count` and `other` planes. */
export const matching = (index, count, other) =>
	other <= 1 || count <= 1 ? 0 : Math.min(other - 1, Math.round((index * (other - 1)) / (count - 1)));

const COLOURS = ['00FF00', 'FF00FF', '00FFFF', 'FFFF00', 'FF0000', '0000FF'];
const RGB = ['FF0000', '00FF00', '0000FF'];

/**
 * The channels of an image for the controls: a name, a colour, whether it shows,
 * and the range of values that goes from black to the colour. `start` and `end` are
 * null for "the least and the most of the plane". From the `omero` block when the
 * image has one, and plain defaults when it has none: one channel is grey, and
 * three are red, green and blue.
 */
export function channelsOf(omero, count) {
	const given = Array.isArray(omero?.channels) ? omero.channels : [];
	return Array.from({ length: Math.max(count, 1) }, (_, at) => {
		const one = given[at] || {};
		const number = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : null);
		const plain = count <= 1 ? 'FFFFFF' : count === 3 ? RGB[at] : COLOURS[at % COLOURS.length];
		const colour = /^[0-9a-f]{6}$/i.test(one.color || '') ? one.color.toUpperCase() : plain;
		return {
			label: String(one.label ?? `channel ${at}`),
			color: colour,
			active: given.length ? one.active !== false : at < 3,
			start: number(one.window?.start),
			end: number(one.window?.end)
		};
	});
}

/** A colour of six hex digits as red, green and blue. */
export const rgbOf = (colour) => [0, 2, 4].map((at) => parseInt(colour.slice(at, at + 2), 16));

/**
 * The values of a channel that are black and the full colour. A side that the user
 * left empty is the least or the most of the plane. A top that is not above the
 * bottom: all that is above the bottom is the full colour.
 */
export function rangeOf(channel, least, most) {
	const low = channel.start ?? least;
	const high = channel.end ?? most;
	return high > low ? [low, high] : [low, low + 1];
}

/**
 * The colour of one object of a label, the same each time for one number, and far
 * from the colour of the number beside it. 0 is no object.
 */
export function labelColour(id) {
	if (!id) return [0, 0, 0];
	// A hash of the number picks a hue: two neighbours get hues that are far apart.
	let hash = Math.imul(Number(id) | 0, 2654435761) >>> 0;
	hash = (hash ^ (hash >>> 15)) >>> 0;
	const hue = (hash % 360) / 60;
	const rise = Math.round(255 * (1 - Math.abs((hue % 2) - 1)));
	const sector = Math.floor(hue);
	return [
		[255, rise, 0],
		[rise, 255, 0],
		[0, 255, rise],
		[0, rise, 255],
		[rise, 0, 255],
		[255, 0, rise]
	][sector];
}

/**
 * The pixels of a plane of a label, as RGBA: each object in its colour, and nothing
 * where no object is. `data` holds the number of the object of each pixel.
 */
export function paintLabels(data, alpha = 255) {
	const out = new Uint8ClampedArray(data.length * 4);
	const seen = new Map();
	for (let at = 0; at < data.length; at++) {
		const id = Number(data[at]);
		if (!id) continue;
		let colour = seen.get(id);
		if (!colour) seen.set(id, (colour = labelColour(id)));
		out[at * 4] = colour[0];
		out[at * 4 + 1] = colour[1];
		out[at * 4 + 2] = colour[2];
		out[at * 4 + 3] = alpha;
	}
	return { pixels: out, objects: seen.size };
}

/** What a reader of an array takes for one plane: a number for each axis but y and x. */
export function planeOf(axes, shape, { z = 0, t = 0, c = 0 } = {}) {
	const at = { z, t, c };
	return axes.map((name, index) => (name === 'y' || name === 'x' ? null : Math.min(Math.max(at[name] ?? 0, 0), shape[index] - 1)));
}

const natural = (a, b) => a.localeCompare(b, undefined, { numeric: true });
const under = (path, folder) => path.startsWith(`${folder}/`);

/** The images inside a node that have their data, by path. */
export const imagesIn = (nodes, path) =>
	nodes.filter((one) => one.type === 'image' && one.state !== 'no_data' && under(one.path, path)).sort((a, b) => natural(a.path, b.path));

/** The labels of an image that have their data. */
export const labelsOf = (nodes, image) =>
	nodes.filter((one) => one.type === 'label' && one.state !== 'no_data' && one.parent?.path === image).sort((a, b) => natural(a.path, b.path));

/**
 * The wells of a plate as a grid: the names of its rows and of its columns, and for
 * each well its first image. The row and the column of a well are the last two
 * parts of its path, as OME-Zarr writes a plate.
 */
export function gridOf(nodes, plate) {
	const wells = nodes.filter((one) => one.type === 'well' && under(one.path, plate));
	const cells = new Map();
	const rows = new Set();
	const columns = new Set();
	for (const well of wells) {
		const [row, column] = well.path.split('/').slice(-2);
		rows.add(row);
		columns.add(column);
		const images = imagesIn(nodes, well.path);
		cells.set(`${row}/${column}`, { well, image: images[0] ?? null, images: images.length });
	}
	return { rows: [...rows].sort(natural), columns: [...columns].sort(natural), cells };
}
