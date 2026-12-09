// One form for a workflow, to compare two of them and to edit one. The workflow copy
// of a run comes from the model of the specification, with each default written
// out (`where: []`, `secondary: {}`, `temporary: false`, `anchor: null`); the draft
// of the page leaves them out. Both say the same. Pure functions, with tests for
// `node --test`.

const empty = (value) =>
	value == null ||
	(Array.isArray(value) && value.length === 0) ||
	(typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === 0);

const copy = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));

/** A part of a selection that names its nodes: `from`, and `where` when it says something. */
function holder(one) {
	const found = { ...one };
	if (empty(found.where)) delete found.where;
	return found;
}

function selection(one) {
	const found = holder(one);
	if (found.anchor == null) delete found.anchor;
	if (found.related) found.related = found.related.map(holder);
	return found;
}

function step(one) {
	const found = { ...one, parameters: one.parameters ?? {}, primary: holder(one.primary ?? { from: [] }) };
	if (!found.temporary) delete found.temporary;
	const secondary = Object.entries(one.secondary || {}).map(([name, value]) => [name, selection(value)]);
	if (secondary.length) found.secondary = Object.fromEntries(secondary);
	else delete found.secondary;
	return found;
}

/**
 * The workflow with no field that only repeats a default. The parameters of a step
 * and of a scan stay as they are: there, a value that looks empty is a value.
 */
export function normal(workflow) {
	const flow = copy(workflow ?? {}) ?? {};
	const found = {
		...flow,
		scans: (flow.scans || []).map((one) => ({ ...one, parameters: one.parameters ?? {} })),
		steps: (flow.steps || []).map(step)
	};
	for (const key of ['filters', 'sources']) if (empty(found[key])) delete found[key];
	return found;
}

/** Two values of JSON say the same: the order of the keys of an object is no part of it. */
export function same(a, b) {
	if (a === b) return true;
	if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') return false;
	if (Array.isArray(a) !== Array.isArray(b)) return false;
	if (Array.isArray(a)) return a.length === b.length && a.every((one, at) => same(one, b[at]));
	const keys = Object.keys(a);
	return keys.length === Object.keys(b).length && keys.every((key) => key in b && same(a[key], b[key]));
}

/** Two workflows say the same. */
export const sameWorkflow = (a, b) => same(normal(a), normal(b));
