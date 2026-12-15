// How the user arranged the workspace: the sizes of the panes, and what is folded.
// The browser keeps it, for every project.
const KEY = 'fractal.layout.v1';

const first = {
	outline: 250, // the width of the outline, in pixels
	outlineView: 'list', // 'list' or 'graph'
	dataset: 400, // the width of the dataset pane
	datasetFolded: false,
	datasetView: 'tree', // 'tree' or 'plate': how the dataset pane shows the nodes
	stepColours: false, // the icon of a node of the tree, on a square in the colour of its step
	outlineFolded: false,
	drawer: 300, // the height of the run drawer when it is open
	drawerOpen: false,
	drawerMax: false, // the drawer fills the page
	drawerTab: 'plan', // 'plan', 'run', 'log' or 'history': what the drawer shows
	panel: null, // 'filters' or 'sources': the panel above the editor
	folds: {} // the parts of an editor that the user folded or opened, by name
};

function read() {
	try {
		const kept = JSON.parse(globalThis.localStorage?.getItem(KEY) || '{}');
		return { ...first, ...(kept && typeof kept === 'object' ? kept : {}) };
	} catch {
		return { ...first };
	}
}

export const layout = $state(read());

let timer = null;

/** Keep the layout in the browser, soon: a drag changes a size many times. */
export function keep() {
	clearTimeout(timer);
	timer = setTimeout(() => {
		try {
			globalThis.localStorage?.setItem(KEY, JSON.stringify($state.snapshot(layout)));
		} catch {
			// The browser keeps nothing: the layout lasts as long as the page.
		}
	}, 200);
}

const clamp = (value, low, high) => Math.min(Math.max(value, low), Math.max(low, high));

/** Change a size by a number of pixels, inside its limits. */
export function resize(key, by, low, high) {
	layout[key] = clamp(layout[key] + by, low, high);
	keep();
}

export function set(key, value) {
	layout[key] = value;
	keep();
}

// A narrow window has room for the editor and one pane beside it. The panes fold to
// rails, and the one that the user opens takes the place of the other. Nothing of
// it is kept: a wide window comes back as the user arranged it.
export const view = $state({ narrow: false, side: null });

/** Whether a side pane, 'outline' or 'dataset', is folded to its rail. */
export const folded = (pane) => (view.narrow ? view.side !== pane : layout[`${pane}Folded`]);

/** Fold a side pane, or open it. */
export function fold(pane, value) {
	if (!view.narrow) set(`${pane}Folded`, value);
	else if (!value) view.side = pane;
	else if (view.side === pane) view.side = null;
}
