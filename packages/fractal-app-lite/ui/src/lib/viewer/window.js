// The viewer of the page is vizarr, in a window of its own. What the page works
// out to open it: which node the viewer reads, and the address of the window.
// Pure functions, with tests for `node --test`.

export const VIEWABLE = ['plate', 'well', 'image', 'label'];

/** The name of the window of the viewer: the next node opens in the same one. */
export const WINDOW = 'fractal-viewer';
export const FEATURES = 'popup=yes,width=1000,height=780';

/**
 * What the viewer opens for a node. vizarr draws a label over its image, and a
 * label alone as an image of numbers. So a label opens its image, with the label
 * on from the start. `parent` is the node record that the label is inside. vizarr
 * finds the labels of an image in its folder `labels`, by the name of their
 * folder: a label at another place opens alone.
 */
export function viewTarget(node, parent = null) {
	if (node.type === 'label' && parent?.type === 'image' && parent.state !== 'no_data') {
		const folder = `${parent.path}/labels/`;
		const name = node.path.startsWith(folder) ? node.path.slice(folder.length) : '';
		if (name && !name.includes('/')) return { path: parent.path, labels: name };
	}
	return { path: node.path, labels: null };
}

/** The address of the page of the viewer, in this application. */
export function viewAddress(dataset, { path, labels = null }) {
	const query = new URLSearchParams({ node: path });
	if (labels) query.set('labels', labels);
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
