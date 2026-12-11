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

/** The address of the explorer on a node of a dataset of this application, and on
 * one of its tables when `table` is given (a key of the explorer: the path of a
 * table, or `images:<name>` for the tables of one name in the images of the node). */
export function explorerAddress(dataset, path, table = null) {
	const query = new URLSearchParams({ app: dataset, node: path });
	if (table) query.set('table', table);
	return `/explorer/#${query}`;
}

/**
 * Where the explorer opens a table node: `{ path, table }` for `explorerAddress`, or
 * null. A table of an image opens its image, with the tables of that name
 * (`images:<name>`); a table of a plate opens the plate, with the table. The explorer
 * shows no table of a well, and a table that is not in the folder `tables` of what
 * holds it is not one that it finds. `parent` is the node record that holds it.
 */
export function explorerTable(node, parent = null) {
	if (node?.type !== 'table' || node.ghost || node.state === 'no_data') return null;
	if (!parent || parent.state === 'no_data' || !['image', 'plate'].includes(parent.type)) return null;
	const start = `${parent.path}/tables/`;
	const name = node.path.startsWith(start) ? node.path.slice(start.length) : '';
	if (!name || name.includes('/')) return null;
	return { path: parent.path, table: parent.type === 'image' ? `images:${name}` : node.path };
}

/**
 * Where "Explore results" opens the explorer at the end of a run: the plate, on a
 * table that the run made (`images:<name>` joins the tables of that name in every
 * image of the plate), or on the list of its tables when the run made none. Null when
 * the dataset has no plate, or no table with data. `nodes` are the node records of
 * the dataset, `run` the id of the run.
 */
export function explorerResults(nodes, run) {
	const plate = nodes.find((one) => one.type === 'plate' && !one.ghost && one.state !== 'no_data');
	if (!plate) return null;
	const holders = new Map(nodes.filter((one) => !one.id).map((one) => [one.path, one]));
	const tables = nodes.filter((one) => one.type === 'table' && !one.ghost && one.state !== 'no_data');
	for (const node of tables.filter((one) => run && one.job_mark?.run === run)) {
		const found = explorerTable(node, holders.get(node.parent?.path) ?? null);
		if (found) return { path: plate.path, table: found.table };
	}
	return tables.length ? { path: plate.path, table: null } : null;
}

/**
 * The click of a link that opens a small window of its own, which the next link of
 * the same `name` opens in too. A click with a key, or with the middle button, is the
 * browser's: a tab. A browser that opens no window leaves the link to do its work.
 */
export function inWindow(address, name, features) {
	return (event) => {
		if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
		const opened = globalThis.open(address, name, features);
		if (!opened) return;
		event.preventDefault();
		opened.focus();
	};
}
