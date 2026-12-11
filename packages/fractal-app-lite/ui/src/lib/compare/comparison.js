// The comparison of two labels of one image, for the page that shows it
// (`routes/compare/[name]`). Pure functions, with tests for `node --test`.
import { viewTarget } from '../viewer/window.js';

/** The two results of a comparison: the key that the server gives each, and its letter on the page. */
export const SIDES = [
	{ key: 'a', letter: 'A' },
	{ key: 'b', letter: 'B' }
];

/**
 * The address of the page of the comparisons of a dataset: one comparison with its
 * `id`, and with none the list of them, where a person opens a new one.
 */
export function compareAddress(dataset, id = null) {
	const page = `/compare/${encodeURIComponent(dataset)}`;
	return id ? `${page}?${new URLSearchParams({ id })}` : page;
}

/**
 * The name of a label as vizarr lists it: the name of its folder in the folder
 * `labels` of its image. Null for a label at another place, which vizarr does not
 * find: the rule is the one of the window of the viewer (`viewTarget`).
 */
export const labelName = (image, path) => viewTarget({ type: 'label', path }, { type: 'image', path: image }).labels;

/**
 * The two sides of a comparison as the page shows them: the label node of each, the
 * note on it, the `label` that vizarr turns on over the image (or null), a `name` to
 * read, and whether it is the one that the person kept.
 */
export function sidesOf(comparison) {
	return SIDES.map(({ key, letter }) => {
		const { node, note = '' } = comparison[key];
		const label = labelName(comparison.image, node);
		return { key, letter, node, note, label, name: label ?? node.split('/').at(-1), kept: comparison.choice === key };
	});
}

/** The letter of the side that the person kept, or null while the comparison is open. */
export const keptLetter = (comparison) => SIDES.find((side) => side.key === comparison.choice)?.letter ?? null;

/**
 * What a person can compare with no agent: each image of the dataset that holds two
 * labels or more that vizarr finds, with these labels, by their paths. `nodes` are
 * the node records of the dataset.
 */
export function comparable(nodes) {
	const there = (node, type) => node.type === type && node.state !== 'no_data';
	const labels = new Map();
	for (const node of nodes) {
		if (!there(node, 'label') || !node.parent) continue;
		const name = labelName(node.parent.path, node.path);
		if (name === null) continue;
		if (!labels.has(node.parent.path)) labels.set(node.parent.path, []);
		labels.get(node.parent.path).push({ path: node.path, name });
	}
	return nodes
		.filter((node) => there(node, 'image') && (labels.get(node.path)?.length ?? 0) >= 2)
		.map((node) => ({ image: node.path, labels: labels.get(node.path).sort((one, other) => one.name.localeCompare(other.name)) }))
		.sort((one, other) => one.image.localeCompare(other.image, undefined, { numeric: true }));
}

/**
 * The request that opens a comparison, from what the form of the page holds: an
 * image, two of its labels and a question. Null while the form does not say one.
 */
export function request({ question, image, a, b }) {
	const text = (question ?? '').trim();
	if (!text || !image || !a || !b || a === b) return null;
	return { question: text, image, a: { node: a, note: '' }, b: { node: b, note: '' } };
}
