// The regions of a ROI table in the view of vizarr. Pure functions, with tests for
// `node --test`.
//
// The view of vizarr is in the unit of the image, micrometres for the data of
// Fractal, and a region of a ROI table is in micrometres from the origin of the
// image: a region goes into the view as it is (`docs/roi-viewer.md`). The camera is
// `{ target: [x, y], zoom }`, as in `window.js`.

/** The corners of a region, for a polygon layer. */
export function outline({ x, y, lenX, lenY }) {
	return [
		[x, y],
		[x + lenX, y],
		[x + lenX, y + lenY],
		[x, y + lenY]
	];
}

/** The region under a point of the view: the smallest one that holds it, or null. */
export function regionAt([px, py], regions) {
	let best = null;
	for (const region of regions) {
		const { x, y, lenX, lenY } = region;
		const inside = px >= x && px <= x + lenX && py >= y && py <= y + lenY;
		if (inside && (!best || lenX * lenY < best.lenX * best.lenY)) best = region;
	}
	return best;
}

/**
 * The camera on a region: its middle at the middle of the viewer, the region 1.5
 * times smaller than the viewer. `size` is the viewer's `{ width, height }`.
 */
export function cameraOn({ x, y, lenX, lenY }, { width, height }) {
	const zoom = Math.log2(Math.min(width / (1.5 * lenX), height / (1.5 * lenY)));
	return { target: [x + lenX / 2, y + lenY / 2], zoom };
}

/**
 * The camera on the whole image: its middle at the middle of the viewer, and
 * `padding` pixels of room on each side of it. `bounds` is the `imageBounds` that
 * vizarr tells (`xMin`, `yMin`, `xMax`, `yMax`, in the unit of the view), and `size`
 * the viewer's `{ width, height }`. Null for an image or a viewer with no size.
 */
export function cameraOnAll({ xMin, yMin, xMax, yMax }, { width, height }, padding = 48) {
	const [wide, high] = [xMax - xMin, yMax - yMin];
	if (!(wide > 0 && high > 0 && width > 0 && height > 0)) return null;
	const room = (pixels) => Math.max(1, pixels - 2 * padding);
	const zoom = Math.log2(Math.min(room(width) / wide, room(height) / high));
	return { target: [(xMin + xMax) / 2, (yMin + yMax) / 2], zoom };
}

/** The camera in the address, `x,y,zoom`, short; `numbers(text, 3)` of `window.js` reads it. */
export function cameraText({ target, zoom }) {
	return [target[0].toFixed(2), target[1].toFixed(2), zoom.toFixed(3)].join(',');
}
