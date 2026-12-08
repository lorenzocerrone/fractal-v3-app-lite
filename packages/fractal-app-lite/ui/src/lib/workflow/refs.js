// The references inside a workflow, and their rename. Pure functions on the JSON of
// a workflow: no state of the page. See fractal_spec.models.workflow.
//
// A step and a scan are named by an entry of `from` ({step} or {scan}): in a
// selection, in a relation of a walk, in a `has_derived` condition, and in a
// source. A filter is named by {filter} in a condition. A source is named by
// {source} in an entry of `from`.

/** Each condition inside `where`, depth first, with a path in words. */
function* conditions(where, place) {
	if (where === undefined || where === null) return;
	if (Array.isArray(where)) {
		for (const [at, one] of where.entries()) yield* conditions(one, `${place} · line ${at + 1}`);
		return;
	}
	yield [where, place];
	if (Array.isArray(where.all)) yield* conditions(where.all, `${place} · all`);
	if (Array.isArray(where.any)) yield* conditions(where.any, `${place} · any`);
	if (where.not !== undefined) yield* conditions(where.not, `${place} · not`);
	if (where.type === 'has_derived' && Array.isArray(where.where)) {
		yield* conditions(where.where, `${place} · has derived`);
	}
}

/** Each place of a workflow that holds entries of `from` or a condition: an
 * object with `from` and/or `where`, and its path in words. */
function* places(workflow) {
	for (const step of workflow.steps || []) {
		const at = `step ${step.id}`;
		if (step.primary) yield [step.primary, `${at} · primary`];
		for (const [name, selection] of Object.entries(step.secondary || {})) {
			if (Array.isArray(selection.related)) {
				for (const [index, relation] of selection.related.entries()) {
					yield [relation, `${at} · ${name} · relation ${index + 1}`];
				}
			} else yield [selection, `${at} · ${name}`];
		}
	}
	for (const [name, where] of Object.entries(workflow.filters || {})) {
		yield [{ where }, `filter ${name}`];
	}
}

/** Each entry of `from` of a workflow, with its path in words. */
function* entries(workflow) {
	for (const [place, path] of places(workflow)) {
		for (const entry of place.from || []) yield [entry, `${path} · from`];
		for (const [condition, where] of conditions(place.where, `${path} · where`)) {
			if (condition.type === 'has_derived') {
				for (const entry of condition.from || []) yield [entry, `${where} · from`];
			}
		}
	}
	for (const [name, list] of Object.entries(workflow.sources || {})) {
		for (const entry of list || []) yield [entry, `source ${name}`];
	}
}

const copy = (workflow) => JSON.parse(JSON.stringify(workflow));

/** Why an id cannot be the new id of a step or a scan, or null. */
export function refusesId(workflow, id, old = null) {
	if (typeof id !== 'string' || !/^[A-Za-z_][A-Za-z0-9_-]*$/.test(id)) {
		return 'an id is a letter or _, then letters, digits, _ or -';
	}
	const taken = [...(workflow.scans || []), ...(workflow.steps || [])].map((one) => one.id);
	if (id !== old && taken.includes(id)) return `the id ${id} is taken`;
	return null;
}

/** The workflow with the step or the scan `old` named `id`, and each place that
 * changed. `kind` is 'step' or 'scan'. Throws when the id is refused. */
export function renameId(workflow, kind, old, id) {
	const reason = refusesId(workflow, id, old);
	if (reason) throw new Error(reason);
	const next = copy(workflow);
	const changed = [];
	const owner = (kind === 'scan' ? next.scans : next.steps)?.find((one) => one.id === old);
	if (!owner) throw new Error(`no ${kind} ${old}`);
	if (old === id) return { workflow: next, changed };
	owner.id = id;
	for (const [entry, path] of entries(next)) {
		if (entry[kind] === old) {
			entry[kind] = id;
			changed.push(path);
		}
	}
	return { workflow: next, changed };
}

/** The workflow with the filter `old` named `name`, and each place that changed. */
export function renameFilter(workflow, old, name) {
	if (!name) throw new Error('a filter has a name');
	const next = copy(workflow);
	if (old === name) return { workflow: next, changed: [] };
	if (name in (next.filters || {})) throw new Error(`the filter ${name} exists`);
	next.filters = Object.fromEntries(
		Object.entries(next.filters || {}).map(([key, value]) => [key === old ? name : key, value])
	);
	const changed = [];
	for (const [place, path] of places(next)) {
		for (const [condition, where] of conditions(place.where, `${path} · where`)) {
			if (condition.filter === old) {
				condition.filter = name;
				changed.push(where);
			}
		}
	}
	return { workflow: next, changed };
}

/** The workflow with the source `old` named `name`, and each place that changed. */
export function renameSource(workflow, old, name) {
	if (!name) throw new Error('a source has a name');
	const next = copy(workflow);
	if (old === name) return { workflow: next, changed: [] };
	if (name in (next.sources || {})) throw new Error(`the source ${name} exists`);
	next.sources = Object.fromEntries(
		Object.entries(next.sources || {}).map(([key, value]) => [key === old ? name : key, value])
	);
	const changed = [];
	for (const [entry, path] of entries(next)) {
		if (entry.source === old) {
			entry.source = name;
			changed.push(path);
		}
	}
	return { workflow: next, changed };
}

/** Each place that names a step, a scan, a filter or a source: what a removal
 * would leave without its target. `kind` is 'step', 'scan', 'filter' or 'source'. */
export function uses(workflow, kind, name) {
	const found = [];
	if (kind === 'filter') {
		for (const [place, path] of places(workflow)) {
			for (const [condition, where] of conditions(place.where, `${path} · where`)) {
				if (condition.filter === name) found.push(where);
			}
		}
		return found;
	}
	for (const [entry, path] of entries(workflow)) if (entry[kind] === name) found.push(path);
	return found;
}
