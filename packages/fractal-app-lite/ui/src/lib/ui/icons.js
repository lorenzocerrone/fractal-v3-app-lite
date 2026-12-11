// The icon of each type of node: the same in the tree, the graph and the editor.
// Each is a list of SVG elements on a grid of 16 × 16, drawn with a line of the
// colour of the type (`--type-<type>` in `app.css`). Pure, with tests for
// `node --test`.

const ICONS = {
	// A plate: a frame with its wells.
	plate: [
		['rect', { x: 1.5, y: 3.5, width: 13, height: 9, rx: 1.5 }],
		...[5, 8, 11].flatMap((cx) => [6.5, 9.5].map((cy) => ['circle', { cx, cy, r: 0.9, fill: true }]))
	],
	// A well: a round well.
	well: [['circle', { cx: 8, cy: 8, r: 5.5 }]],
	// An image: a picture, a frame with a hill and a sun.
	image: [
		['rect', { x: 2, y: 2.5, width: 12, height: 11, rx: 1.5 }],
		['path', { d: 'M2.5 12 L6.5 7.5 L9.5 10.5 L11 9 L13.5 11.5' }],
		['circle', { cx: 10.5, cy: 5.5, r: 1.2 }]
	],
	// A label: objects, two blobs that touch.
	label: [
		['circle', { cx: 6, cy: 7, r: 3.8 }],
		['circle', { cx: 10.5, cy: 10, r: 3 }]
	],
	// A table: a grid with a head.
	table: [
		['rect', { x: 2, y: 2.5, width: 12, height: 11, rx: 1.5 }],
		['path', { d: 'M2 6 H14 M2 9.5 H14 M6.5 6 V13.5' }]
	],
	// A collection: frames on a pile.
	collection: [
		['rect', { x: 2, y: 5, width: 9, height: 9, rx: 1.5 }],
		['path', { d: 'M5 2.5 H12 Q13.5 2.5 13.5 4 V11' }]
	],
	// Any other type: a diamond.
	other: [['path', { d: 'M8 2.5 L13.5 8 L8 13.5 L2.5 8 Z' }]]
};

/** The types that have an icon of their own. */
export const ICON_TYPES = Object.keys(ICONS).filter((type) => type !== 'other');

/** The type an icon is drawn for: the type itself, or `other`. */
export const iconType = (type) => (type in ICONS && type !== 'other' ? type : 'other');

/** The elements of the icon of a type: `[tag, attributes]`. */
export const iconOf = (type) => ICONS[iconType(type)];
