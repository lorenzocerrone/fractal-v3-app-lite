// The comparison of two labels of one image, for the centre of the workspace that
// shows it (`centre/ComparisonView.svelte`) and for the table of the comparisons in
// the history. Pure functions, with tests for `node --test`.
import { viewTarget } from '../viewer/window.js';
import { diff } from '../workflow/diff.js';
import { normal } from '../workflow/normal.js';
import { nothing, writeQuery } from '../stores/query.js';
import { madeBy } from '../workspace/made.js';

/** The two results of a comparison: the key that the server gives each, and its letter on the page. */
export const SIDES = [
	{ key: 'a', letter: 'A' },
	{ key: 'b', letter: 'B' }
];

/**
 * The address of the comparisons of a dataset: the workspace of its project, with one
 * comparison in the centre with its `id`, and with none the history, which lists them
 * and where a person opens a new one.
 */
export function compareAddress(dataset, id = null) {
	const query = id ? { ...nothing(), show: 'comparison', comparison: id } : { ...nothing(), show: 'history' };
	return `/projects/${encodeURIComponent(dataset)}${writeQuery(query)}`;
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

/**
 * The state of a comparison in the history and in its view: { kind, letter }.
 * `kind`: 'waiting', or 'kept' with the letter of the side that the person kept.
 */
export const stateOf = (comparison) => {
	const letter = keptLetter(comparison);
	return letter ? { kind: 'kept', letter } : { kind: 'waiting', letter: null };
};

/**
 * What the page knows of a side of a comparison from the node record of its label:
 * { run, step }. `run`: the id of the run that made it, or null (a label that a
 * person brought, or a scan found); `step`: the id of the step that made it, or null.
 * `steps`: the steps of the workflow of now, which tell the step of a node that has
 * no owner, by its task.
 */
export function madeOf(node, steps = []) {
	if (!node || node.provenance?.scan) return { run: null, step: null };
	const at = madeBy(node, steps);
	return { run: node.job_mark?.run ?? null, step: node.owner ?? (at < 0 ? null : steps[at].id) };
}

/** The parameter rows of the changes from one workflow to another, and how many
 * other parts and entries changed. */
function parameterRows(changes, steps) {
	const rows = [];
	let more = 0;
	for (const one of changes) {
		if (one.change !== 'changed' || one.kind !== 'step') {
			more += Math.max(1, one.parts.length);
			continue;
		}
		for (const part of one.parts) {
			if (!part.what.startsWith('parameter ')) {
				more++;
				continue;
			}
			rows.push({ steps: steps(one.id), parameter: part.what.slice('parameter '.length), a: part.before, b: part.after });
		}
	}
	return { rows, more };
}

/**
 * What differs between the two sides of a comparison (board R): each side is a node,
 * a node says the run that made it, and a run holds its workflow. `sides`: the two
 * sides, A then B, each { letter, run, step, workflow } (`madeOf`, and the workflow
 * of the run: null while the page reads it, false when it could not).
 *
 * The answer: { state, missing, rows, more, sameRun }.
 * - `state`: 'no-run' when a side has no run (`missing`: their letters), 'unread'
 *   when the workflow of a run could not be read (`missing` too), 'reading' while a
 *   workflow is not read, else 'ready'.
 * - `rows`: one for each parameter that differs, by `diff.js`: { steps, parameter, a,
 *   b }, `steps` the step of the row in each workflow ({ id, name, index }, one when
 *   it is one step). When two steps made the two sides, their parameters are compared
 *   first; then each step that both workflows hold.
 * - `more`: how many other things differ (a step added, an input, a task).
 * - `sameRun`: one run made both sides.
 */
export function differs(sides) {
	const missing = sides.filter((side) => !side.run).map((side) => side.letter);
	if (missing.length) return { state: 'no-run', missing, rows: [], more: 0, sameRun: false };
	const unread = sides.filter((side) => side.workflow === false).map((side) => side.letter);
	if (unread.length) return { state: 'unread', missing: unread, rows: [], more: 0, sameRun: false };
	if (sides.some((side) => !side.workflow)) return { state: 'reading', missing: [], rows: [], more: 0, sameRun: false };
	const [a, b] = sides.map((side) => ({ ...side, workflow: normal(side.workflow) }));
	const stepOf = (side, id) => {
		const index = side.workflow.steps.findIndex((one) => one.id === id);
		return index < 0 ? null : { id, name: side.workflow.steps[index].name || id, index, step: side.workflow.steps[index] };
	};
	const plain = ({ id, name, index }) => ({ id, name, index });
	const rows = [];
	let more = 0;
	// Two steps made the two sides: their parameters, as if one step.
	const [one, two] = [stepOf(a, a.step), stepOf(b, b.step)];
	if (one && two && one.id !== two.id) {
		const only = (found) => ({ scans: [], steps: [{ ...found.step, id: 'made', name: '' }], filters: {}, sources: {} });
		const found = parameterRows(diff(only(one), only(two)), () => [plain(one), plain(two)]);
		rows.push(...found.rows);
	}
	const found = parameterRows(diff(a.workflow, b.workflow), (id) => {
		const [here, there] = [stepOf(a, id), stepOf(b, id)];
		return [plain(there ?? here)];
	});
	rows.push(...found.rows);
	more += found.more;
	return { state: 'ready', missing: [], rows, more, sameRun: a.run === b.run };
}

/**
 * The values of the rows of `differs` for one side (`a` or `b`), for the head of that
 * side: [{ parameter, value }], at most `count`, one for each name of a parameter.
 * Where two rows have the same name, the row of `step`, the step that made the side.
 */
export function valuesOf(rows, key, step = null, count = 2) {
	const mine = (row) => row.steps.some((one) => one.id === step);
	const ordered = [...rows.filter(mine), ...rows.filter((row) => !mine(row))];
	const found = [];
	for (const row of ordered) {
		if (found.length >= count) break;
		if (found.some((one) => one.parameter === row.parameter)) continue;
		found.push({ parameter: row.parameter, value: row[key] });
	}
	return found;
}
