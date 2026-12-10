// The tree of a dataset, after the mock "0 · Dataset tree" (docs/explorer-mocks/): the
// dataset, its plates, their wells, their images, and the labels and tables of each,
// from the catalogue that the page has read (lib/catalogue/catalogue.js). Pure
// functions, tested with `node --test`.

/** The kinds of node, the letter of each and its name. */
export const KINDS = {
	dataset: { badge: 'DS', name: 'Dataset' },
	plate: { badge: 'P', name: 'Plate' },
	well: { badge: 'W', name: 'Well' },
	image: { badge: 'I', name: 'Image' },
	label: { badge: 'L', name: 'Label' },
	table: { badge: 'T', name: 'Table' },
	group: { badge: '…', name: 'Folder' }
};

/** The kinds that a filter can hide. */
export const HIDABLE = ['plate', 'well', 'image', 'label', 'table'];

/**
 * @typedef {{ id: string, kind: keyof typeof KINDS, label: string, meta: string,
 *   record?: any, children: TreeNode[] }} TreeNode
 */

const plural = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
const byName = (a, b) => a.label.localeCompare(b.label, undefined, { numeric: true });

/** A folder of tables, `tables`, under a node; nothing for a node with no table. */
function tablesOf(parent, tables) {
	const own = tables.filter((table) => table.parent === parent);
	if (!own.length) return [];
	const children = own
		.map((table) => ({ id: table.path, kind: 'table', label: table.name, meta: `${table.kind} · ${table.format}`, record: table, children: [] }))
		.sort(byName);
	return [{ id: `${parent ? `${parent}/` : ''}tables`, kind: 'group', label: 'tables', meta: String(children.length), children }];
}

/**
 * The tree of what the catalogue holds.
 * @param {import('./catalogue/catalogue.js').Catalogue} catalogue
 * @returns {TreeNode}
 */
export function buildTree(catalogue) {
	const { tables } = catalogue;
	const imageNode = (image) => ({
		id: image.path,
		kind: 'image',
		label: image.name,
		meta: image.axes?.length ? image.axes.join(' ') : '',
		record: image,
		children: [
			...image.labels.map((name) => ({
				id: `${image.path}/labels/${name}`,
				kind: 'label',
				label: name,
				meta: 'label',
				record: { path: `${image.path}/labels/${name}`, name, parent: image.path, type: 'label' },
				children: []
			})),
			...tablesOf(image.path, tables)
		]
	});
	const images = new Map(catalogue.images.map((image) => [image.path, image]));
	const wellNode = (well) => ({
		id: well.path,
		kind: 'well',
		label: `${well.row}/${well.column}`,
		meta: plural(well.images.length, 'image'),
		record: well,
		children: [...tablesOf(well.path, tables), ...well.images.filter((path) => images.has(path)).map((path) => imageNode(images.get(path)))]
	});
	const inWells = new Set(catalogue.wells.flatMap((well) => well.images));
	const plateNode = (plate) => {
		const wells = catalogue.wells.filter((well) => well.parent === plate.path);
		return {
			id: plate.path,
			kind: 'plate',
			label: plate.name,
			meta: `${plural(wells.length, 'well')} · ${plate.rows.length} × ${plate.columns.length}`,
			record: plate,
			children: [...tablesOf(plate.path, tables), ...wells.map(wellNode)]
		};
	};
	const top = [
		...catalogue.plates.map(plateNode),
		...catalogue.images.filter((image) => !inWells.has(image.path)).map(imageNode),
		...tablesOf('', tables)
	];
	return {
		id: '',
		kind: 'dataset',
		label: catalogue.dataset?.name || 'dataset',
		meta: plural(top.filter((node) => node.kind !== 'group').length, 'node'),
		record: null,
		children: top
	};
}

/** The nodes from the root to the node `id`, or null. */
export function trail(root, id) {
	if (root.id === id) return [root];
	for (const child of root.children) {
		const found = trail(child, id);
		if (found) return [root, ...found];
	}
	return null;
}

/** Each node of the tree, one after the other. */
export function* walk(node) {
	yield node;
	for (const child of node.children) yield* walk(child);
}

/**
 * The rows that the tree shows: the open nodes, or with a search, each node whose name
 * holds it and the nodes above it; a hidden kind is skipped, and its children move up.
 * @param {TreeNode} root
 * @param {{ open: Set<string>, query?: string, hidden?: Set<string> }} options
 * @returns {{ node: TreeNode, depth: number, open: boolean }[]}
 */
export function rows(root, { open, query = '', hidden = new Set() }) {
	const q = query.trim().toLowerCase();
	const matches = (node) => node.label.toLowerCase().includes(q) || node.children.some(matches);
	const out = [];
	const visit = (node, depth) => {
		if (q && !matches(node)) return;
		const isOpen = q ? true : open.has(node.id);
		if (hidden.has(node.kind)) {
			if (isOpen) for (const child of node.children) visit(child, depth);
			return;
		}
		out.push({ node, depth, open: isOpen && node.children.length > 0 });
		if (isOpen) for (const child of node.children) visit(child, depth + 1);
	};
	visit(root, 0);
	return out;
}

/** The nodes that are open at first: the root, and the path to the chosen node. */
export function openAt(root, id) {
	const path = trail(root, id) ?? [root];
	return new Set([root.id, ...path.slice(0, -1).map((node) => node.id)]);
}

/** What a node holds, as the record of the mock lists it. */
export function holds(node) {
	const count = (kind) => node.children.flatMap((child) => (child.kind === 'group' ? child.children : [child])).filter((one) => one.kind === kind).length;
	const out = [];
	for (const [kind, name] of [
		['plate', 'Plates'],
		['well', 'Wells'],
		['image', 'Images'],
		['label', 'Labels'],
		['table', 'Tables']
	]) {
		const n = count(kind);
		if (n) out.push([name, String(n)]);
	}
	return out;
}

/**
 * The record of a node: what its Fractal block says, for a person.
 * @param {TreeNode} node
 * @param {Record<string, any> | null} block the Fractal block, when it is not in the record (a label)
 * @param {{ provenance?: boolean }} [options] with no provenance in the data, the lack of
 *   a block is not news
 */
export function recordOf(node, block = node.record?.fractal ?? null, { provenance: withProvenance = true } = {}) {
	const out = [['kind', KINDS[node.kind].name.toLowerCase()]];
	const record = node.record;
	if (record?.path !== undefined) out.push(['path', record.path || '(the root)']);
	if (node.kind === 'table' && record) {
		out.push(['table', record.kind]);
		out.push(['format', record.format]);
		if (record.region) out.push(['region', record.region]);
		if (record.indexKey) out.push(['index', record.indexKey]);
		if (record.note) out.push(['note', record.note]);
	}
	if (node.kind === 'image' && record?.axes?.length) out.push(['axes', record.axes.join(', ')]);
	if (node.kind === 'plate' && record) out.push(['layout', `${record.rows.length} rows × ${record.columns.length} columns`]);
	const provenance = block?.provenance;
	if (provenance?.task) {
		const { package: pkg, name, version } = provenance.task;
		out.push(['task', [pkg, name, version].filter(Boolean).join(' ')]);
		const parameters = provenance.parameters ?? {};
		if (Object.keys(parameters).length) out.push(['parameters', Object.entries(parameters).map(([key, value]) => `${key}=${JSON.stringify(value)}`).join(', ')]);
	} else if (block) out.push(['task', 'none: not written by a task']);
	if (block?.role) out.push(['role', block.role]);
	if (block?.job_mark?.run) out.push(['run', block.job_mark.run]);
	if (block?.hash) out.push(['hash', `${block.hash.slice(0, 12)}…`]);
	if (withProvenance && !block && node.kind !== 'group' && node.kind !== 'dataset') out.push(['Fractal block', 'none']);
	return out;
}
