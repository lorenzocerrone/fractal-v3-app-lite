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

/**
 * What a step reads, one link for each entry of `from` that names a scan or a
 * step: { from, output, primary, argument, relation, type, via }. `primary`: the
 * link feeds the primary node argument; else `argument` names the secondary one.
 * `relation`: the index of the relation (0 for a selection of `from`), with `type`
 * the type of the relation (null for `from`). `via`: null for an entry of the
 * selection, { condition: true } for a `has_derived` condition of its `where`,
 * { filter } for a filter that the `where` names, and { source } for a source.
 */
export function inputLinks(workflow, id) {
	const step = (workflow.steps || []).find((one) => one.id === id);
	const found = [];
	if (!step) return found;
	// A source names steps; a source that names a source is read once, so a cycle
	// of sources ends.
	const take = (entry, where, via, seen = new Set()) => {
		if (entry.source !== undefined) {
			if (seen.has(entry.source)) return;
			seen.add(entry.source);
			for (const one of workflow.sources?.[entry.source] || []) {
				take(one, where, via ?? { source: entry.source }, seen);
			}
			return;
		}
		const from = entry.step ?? entry.scan;
		if (from === undefined || from === id) return;
		found.push({ from, output: entry.output ?? null, ...where, via });
	};
	const read = (place, where) => {
		for (const entry of place.from || []) take(entry, where, null);
		for (const [condition] of conditions(place.where, '')) {
			if (condition.type === 'has_derived') {
				for (const entry of condition.from || []) take(entry, where, { condition: true });
			}
			if (condition.filter !== undefined) readFilter(condition.filter, where, condition.filter, new Set());
		}
	};
	// A filter, and each filter that it names, once: `named` is the filter that the
	// step names.
	const readFilter = (name, where, named, seen) => {
		if (seen.has(name)) return;
		seen.add(name);
		for (const [condition] of conditions(workflow.filters?.[name], '')) {
			if (condition.type === 'has_derived') {
				for (const entry of condition.from || []) take(entry, where, { filter: named });
			}
			if (condition.filter !== undefined) readFilter(condition.filter, where, named, seen);
		}
	};
	if (step.primary) read(step.primary, { primary: true, argument: null, relation: null, type: null });
	for (const [name, selection] of Object.entries(step.secondary || {})) {
		if (Array.isArray(selection.related)) {
			for (const [index, relation] of selection.related.entries()) {
				read(relation, { primary: false, argument: name, relation: index, type: relation.type ?? null });
			}
		} else read(selection, { primary: false, argument: name, relation: 0, type: null });
	}
	return found;
}

/** The ids of the scans and of the steps that a step names: in its selections,
 * through the filters that its conditions name, and through the sources that its
 * entries name. Scans and steps share one space of ids. */
export function inputsOf(workflow, id) {
	return new Set(inputLinks(workflow, id).map((link) => link.from));
}

/** The ids of the steps that a step names (see `inputsOf`). */
export function dependsOn(workflow, id) {
	const steps = new Set((workflow.steps || []).map((one) => one.id));
	return new Set([...inputsOf(workflow, id)].filter((name) => steps.has(name)));
}

/** Why the step at `index` cannot move by `by` (-1 up, 1 down), or null: a step
 * comes after each step that it names. */
export function refusesMove(workflow, index, by) {
	const steps = workflow.steps || [];
	const other = steps[index + by];
	if (!other) return 'no step there';
	const [first, second] = by < 0 ? [other, steps[index]] : [steps[index], other];
	if (dependsOn(workflow, second.id).has(first.id)) {
		return `${second.id} selects from ${first.id}, so it comes after it`;
	}
	return null;
}
