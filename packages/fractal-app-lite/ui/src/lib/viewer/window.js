// The viewer of the page is vizarr, in a window of its own. What the page works
// out to open it: which node the viewer reads, and the address of the window.
// Pure functions, with tests for `node --test`.

export const VIEWABLE = ['plate', 'well', 'image', 'label'];

/** The name of the window of the viewer: the next node opens in the same one. */
export const WINDOW = 'fractal-viewer';
export const FEATURES = 'popup=yes,width=1000,height=780';

/** The name of a node in the folder `folder` of its image (`labels`, `tables`), or null. */
function inFolderOf(node, image, folder) {
	if (image?.type !== 'image' || image.state === 'no_data') return null;
	const start = `${image.path}/${folder}/`;
	const name = node.path.startsWith(start) ? node.path.slice(start.length) : '';
	return name && !name.includes('/') ? name : null;
}

/**
 * What the viewer opens for a node. vizarr draws a label over its image, and a
 * label alone as an image of numbers. So a label opens its image, with the label
 * on from the start. `parent` is the node record that the label is inside. vizarr
 * finds the labels of an image in its folder `labels`, by the name of their
 * folder: a label at another place opens alone.
 *
 * A table of an image opens its image, with the regions of the table over it
 * (`vizarr/regions.jsx`), when it is a ROI table: the window says when it is not.
 * A table of a well or a plate, or not in the folder `tables` of its image, has no
 * viewer (`canView`).
 */
export function viewTarget(node, parent = null) {
	if (node.type === 'label') {
		const name = inFolderOf(node, parent, 'labels');
		if (name) return { path: parent.path, labels: name, table: null };
	}
	if (node.type === 'table') {
		const name = inFolderOf(node, parent, 'tables');
		if (name) return { path: parent.path, labels: null, table: name };
	}
	return { path: node.path, labels: null, table: null };
}

/** Whether a node has the button of the viewer: a node with data that vizarr reads. */
export function canView(node, parent = null) {
	if (node.state === 'no_data') return false;
	if (node.type === 'table') return viewTarget(node, parent).table !== null;
	return VIEWABLE.includes(node.type);
}

/** The address of the page of the viewer, in this application. */
export function viewAddress(dataset, { path, labels = null, table = null }) {
	const query = new URLSearchParams({ node: path });
	if (labels) query.set('labels', labels);
	if (table) query.set('table', table);
	return `/view/${encodeURIComponent(dataset)}?${query}`;
}

/**
 * The text that vizarr gives to the box that turns a label on and off. vizarr has
 * no word to start with a label on, so the window finds this box and clicks it.
 */
export const labelSwitch = (name) => `Toggle label ${name}`;

/** `count` numbers with commas between them, as an address holds them, or null. */
export function numbers(text, count) {
	const found = (text ?? '').split(',').map((one) => (one.trim() === '' ? NaN : Number(one)));
	return found.length === count && found.every(Number.isFinite) ? found : null;
}

/** The corners of the rectangle `[x, y, width, height]`, for a polygon layer. */
export function corners([x, y, width, height]) {
	return [
		[x, y],
		[x + width, y],
		[x + width, y + height],
		[x, y + height]
	];
}

/**
 * Where a point of the view is on the screen, in pixels from the top left of the
 * viewer. The camera of vizarr is the point of the view at the middle of the
 * viewer (`target`) and a zoom: one unit of the view is 2^zoom pixels.
 */
export function onScreen([x, y], { target, zoom }, { width, height }) {
	const scale = 2 ** zoom;
	return [width / 2 + (x - target[0]) * scale, height / 2 + (y - target[1]) * scale];
}

// The explorer of feature tables (packages/fractal-explorer), which the application
// serves under /explorer/. It opens a plate, a well or an image: the list of its
// tables, then a feature table. It asks the application where the files are itself,
// from the name of the dataset, so its address holds no address of files.

/** The name of the window of the explorer: the next node opens in the same one. */
export const EXPLORER_WINDOW = 'fractal-explorer';
export const EXPLORER_FEATURES = 'popup=yes,width=1400,height=950';

/** The nodes that the explorer opens: what holds tables. */
export const EXPLORABLE = ['plate', 'well', 'image'];

/** Whether a node has the button of the explorer. */
export const canExplore = (node) => EXPLORABLE.includes(node.type) && node.state !== 'no_data' && !node.ghost;

/** The address of the explorer on a node of a dataset of this application. */
export function explorerAddress(dataset, path) {
	return `/explorer/#${new URLSearchParams({ app: dataset, node: path })}`;
}
