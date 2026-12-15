// From a row of a feature table to its object in an image: which image, which label,
// and where the object is. Pure functions, tested with `node --test`.
//
// - The image: the image of the table, for a table of one image; else the path of
//   its image that a row of the image tables of one name carries (`IMAGE`, which the
//   table reader adds: an image in no well has nothing else); else the place of the
//   row (`row`, `column`, `path_in_well`), which is all that a plate table has.
// - The label: the `region` of the table of the image. A plate table has no region
//   (docs/explorer.md): its label is the region of the image tables that it was made
//   from, which its provenance names.
// - Where: the row of the label in a masking ROI table of the image, when there is
//   one (a box, as ngio writes it); else `centroid_x` and `centroid_y`, with a size
//   from `area` (a circle of that area, a ball of that volume with `centroid_z`);
//   else nothing, and the viewer shows the whole image.
//
// Places are in micrometres from the origin of the image: the unit of a ROI table, of
// the centroids that `measure_features` writes, and of the view of vizarr.

import { IMAGE } from './tables/index.js';

/** The columns that place a row in a plate. */
export const PLACE = ['row', 'column', 'path_in_well'];
const WHERE = ['centroid_x', 'centroid_y', 'centroid_z', 'area'];

/**
 * The columns of a table that the object of a row needs, of those it has; and the path
 * of its image, which is in no list of columns: the engine answers it for the rows
 * that carry one.
 */
export function locatingColumns(columns, indexKey) {
	const names = new Set(columns.map((column) => column.name));
	return [...[indexKey, ...PLACE, ...WHERE].filter((name, at, all) => name && names.has(name) && all.indexOf(name) === at), IMAGE];
}

/**
 * The path of the image of a row, or null.
 * @param {import('./catalogue/catalogue.js').Catalogue} catalogue
 * @param {string} tableKey a table path, or `images:<name>` for the image tables of one name
 * @param {Record<string, any>} values the values of the row
 */
export function imageOf(catalogue, tableKey, values) {
	const record = catalogue.tables.find((one) => one.path === tableKey);
	if (record?.level === 'image') return record.parent;
	// The path that the row carries, when it is an image of this node.
	const carried = values[IMAGE];
	if (carried && catalogue.images.some((image) => image.path === carried)) return carried;
	if (values.row === null || values.row === undefined || values.column === null || values.column === undefined) return null;
	// A plate table places its rows in its plate; the image tables of one name, in any.
	const plate = record?.level === 'plate' ? record.parent : null;
	const well = catalogue.wells.find(
		(one) =>
			(plate === null || one.parent === plate) &&
			one.row === String(values.row) &&
			Number(one.column) === Number(values.column) &&
			Number.isFinite(Number(values.column))
	);
	if (!well) return null;
	const inWell = values.path_in_well ?? well.images[0]?.split('/').at(-1);
	const path = `${well.path}/${inWell}`;
	return catalogue.images.some((image) => image.path === path) ? path : null;
}

/** The label that the rows of a table measure in an image, or null. */
export function labelOf(catalogue, tableKey, image) {
	const labels = catalogue.images.find((one) => one.path === image)?.labels ?? [];
	const record = catalogue.tables.find((one) => one.path === tableKey);
	let region = record?.region ?? null;
	if (!region && tableKey.startsWith('images:')) {
		const name = tableKey.slice('images:'.length);
		region = catalogue.tables.find((one) => one.parent === image && one.name === name)?.region ?? null;
	}
	if (!region && record?.level === 'plate') {
		// The image tables that the plate table was made from: the one of this image,
		// else any of them.
		const made = (record.fractal?.provenance?.secondary?.tables ?? []).map((one) => one.path);
		const from = catalogue.tables.filter((one) => made.includes(one.path) && one.region);
		region = (from.find((one) => one.parent === image) ?? from[0])?.region ?? null;
	}
	if (region && (labels.includes(region) || labels.length === 0)) return region;
	return labels.length === 1 ? labels[0] : region;
}

/** The masking ROI table of a label in an image, or null. */
export const maskingTable = (catalogue, image, label) =>
	catalogue.tables.find((one) => one.parent === image && one.type === 'masking_roi_table' && one.region === label) ?? null;

const finite = (value) => typeof value === 'number' && Number.isFinite(value);

/**
 * The box of an object from its centroid, `{ x, y, lenX, lenY }`, or null. Its size is
 * the circle of its area (a ball of its volume when the table has `centroid_z`), or a
 * point when the table has no area.
 */
export function centroidBox(values) {
	if (!finite(values.centroid_x) || !finite(values.centroid_y)) return null;
	const size = finite(values.area) && values.area > 0 ? values.area : 0;
	const radius = finite(values.centroid_z) ? Math.cbrt((3 * size) / (4 * Math.PI)) : Math.sqrt(size / Math.PI);
	const box = { x: values.centroid_x - radius, y: values.centroid_y - radius, lenX: 2 * radius, lenY: 2 * radius };
	return finite(values.centroid_z) ? { ...box, z: values.centroid_z } : box;
}

/**
 * The box of a label value in the columns of a masking ROI table, as ngio writes it, or
 * null. `rows` holds the index column (`index`) and `x_micrometer`, `y_micrometer`,
 * `len_x_micrometer`, `len_y_micrometer`, each as an array; with `z_micrometer` and
 * `len_z_micrometer`, `zRange` is the box in z, from edge to edge.
 */
export function roiBox(rows, index, label) {
	const keys = rows[index];
	if (!keys) return null;
	const at = Array.from(keys.codes ? keys.codes.map((code) => keys.labels[code]) : keys).findIndex(
		(value) => String(value) === String(label)
	);
	if (at < 0) return null;
	const [x, y, lenX, lenY] = ['x_micrometer', 'y_micrometer', 'len_x_micrometer', 'len_y_micrometer'].map((name) => rows[name]?.[at]);
	if (![x, y, lenX, lenY].every(finite)) return null;
	const [z, lenZ] = [rows.z_micrometer?.[at], rows.len_z_micrometer?.[at]];
	return finite(z) && finite(lenZ) ? { x, y, lenX, lenY, zRange: [z, z + lenZ] } : { x, y, lenX, lenY };
}

/**
 * What the camera shows around an object: the object and some of what is around it,
 * at least `least` micrometres wide.
 */
export function around(box, least = 40) {
	const side = Math.max(least, 3 * Math.max(box.lenX, box.lenY));
	const cx = box.x + box.lenX / 2;
	const cy = box.y + box.lenY / 2;
	return { x: cx - side / 2, y: cy - side / 2, lenX: side, lenY: side };
}

/** The camera on a box: its middle at the middle of the viewer, the box filling it. */
export function cameraOn({ x, y, lenX, lenY }, { width, height }) {
	const zoom = Math.log2(Math.min(width / lenX, height / lenY));
	return { target: [x + lenX / 2, y + lenY / 2], zoom };
}

/**
 * The plane of the middle of a box in an image of `planes` planes, whose level 0 has
 * this `scale` and these `axes`; null for a box or an image with no z. Two ways to say
 * z: `z`, a centroid, where plane k is at k times its size (as skimage measures with a
 * spacing); `zRange`, the edges of a box of a ROI table, where plane k spans k to k + 1
 * times its size.
 */
export function planeOf(box, { axes, scale }, planes) {
	const at = axes.indexOf('z');
	if (!box || at < 0 || !(planes > 0)) return null;
	const size = finite(scale?.[at]) && scale[at] > 0 ? scale[at] : 1;
	let plane;
	if (Array.isArray(box.zRange) && box.zRange.every(finite)) plane = Math.floor((box.zRange[0] + box.zRange[1]) / 2 / size);
	else if (finite(box.z)) plane = Math.round(box.z / size);
	else return null;
	return Math.min(planes - 1, Math.max(0, plane));
}

/** The axes and the scale of level 0 of an image, from the attributes of its group. */
export function levelZero(attributes) {
	const multiscale = (attributes?.ome ?? attributes)?.multiscales?.[0];
	const axes = (multiscale?.axes ?? []).map((axis) => (typeof axis === 'string' ? axis : axis.name));
	const scale = multiscale?.datasets?.[0]?.coordinateTransformations?.find((one) => one.type === 'scale')?.scale ?? null;
	return { axes, scale };
}

/** The corners of a box, for a polygon layer. */
export const outline = ({ x, y, lenX, lenY }) => [
	[x, y],
	[x + lenX, y],
	[x + lenX, y + lenY],
	[x, y + lenY]
];
