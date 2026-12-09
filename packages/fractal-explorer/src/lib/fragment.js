// The state of a view is in the fragment of the URL:
//
//   #source=<base URL>&node=<path>&table=<table>&view=<JSON>
//   #app=<dataset>&node=<path>&table=<table>&view=<JSON>     (in the Fractal app)
//   #source=<base URL>&node=<path>&tree=<path>                (the tree, on a node)
//
// In the Fractal app, `app` names the dataset, and the page asks the app where its
// files are (src/lib/app.js): the address, which changes, is not in the link.
// The base URL holds the token of the data service, and the browser never sends a
// fragment to the server of the page. `table` is the path of a table, or
// `images:<name>` for the tables of one name in the images of the node. `view` is the
// document of the explorer: the filters and the plots (see src/lib/view.js). `tree`
// opens the tree of the dataset in place of the list of tables, on the node of that
// path ('' for the dataset). The keys
// that this version does not know are kept, so a link of a later version loses
// nothing here.

/**
 * @typedef {{ source: string, app: string, node: string, table: string,
 *   view: Record<string, any> | null, tree: string | null, rest: [string, string][] }} View
 */

/** The view of a fragment, with or without its `#`. */
export function parseFragment(hash) {
	const params = new URLSearchParams(String(hash ?? '').replace(/^#/, ''));
	/** @type {View} */
	const view = { source: '', app: '', node: '', table: '', view: null, tree: null, rest: [] };
	for (const [key, value] of params) {
		if (key === 'source') view.source = value.trim();
		else if (key === 'app') view.app = value.trim();
		else if (key === 'node') view.node = normalPath(value);
		else if (key === 'table') view.table = value.trim();
		else if (key === 'view') view.view = parseView(value);
		else if (key === 'tree') view.tree = normalPath(value);
		else view.rest.push([key, value]);
	}
	return view;
}

function parseView(text) {
	try {
		const value = JSON.parse(text);
		return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
	} catch {
		return null;
	}
}

/** The fragment of a view, with its `#`. */
export function formatFragment({ source = '', app = '', node = '', table = '', view = null, tree = null, rest = [] }) {
	const params = new URLSearchParams();
	// In the app, the dataset and not the address of its files.
	if (app) params.set('app', app);
	else if (source) params.set('source', source);
	if (node) params.set('node', normalPath(node));
	if (table) params.set('table', table);
	if (table && view) params.set('view', JSON.stringify(view));
	if (!table && tree !== null && tree !== undefined) params.set('tree', normalPath(tree));
	for (const [key, value] of rest) params.append(key, value);
	const text = params.toString();
	return text ? `#${text}` : '';
}

/** A path of a node in its normal form: no leading, trailing or double `/`, no `.`. */
export function normalPath(path) {
	return String(path ?? '')
		.split('/')
		.filter((part) => part !== '' && part !== '.')
		.join('/');
}
