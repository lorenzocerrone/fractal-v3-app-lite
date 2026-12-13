// What the step editor says of the runs of its step (step 8 of the plan of the centre
// pane): the last run that ran jobs of the step, the run that goes on, the values that
// a run used where the draft has another, and the outputs of the step that exist,
// for the example output. Pure, with tests for `node --test`.

/** The counts of a step in a run summary (`counts` of the record), or null. */
export const countsIn = (run, step) => (run?.counts || []).find((one) => one.step === step) ?? null;

/** The jobs of a step that ended in a run, done or failed, from its counts. */
export function ranIn(run, step) {
	const counts = countsIn(run, step);
	return counts ? (counts.done || 0) + (counts.failed || 0) : 0;
}

/**
 * The last run of a step: the newest run that ended and ran jobs of it, from the
 * summaries of the runs, the newest first. Null when none of them did.
 */
export const lastRunOf = (runs, step) =>
	(runs || []).find((one) => one.state !== 'active' && ranIn(one, step) > 0) ?? null;

/** The run that goes on, or null. */
export const activeRun = (runs) => (runs || []).find((one) => one.state === 'active') ?? null;

/** The parameters of a step in a workflow (the copy that a run holds), or null when
 * the workflow has no step with that id. */
export function parametersIn(workflow, step) {
	const found = (workflow?.steps || []).find((one) => one.id === step);
	return found ? found.parameters || {} : null;
}

/** A JSON value with its keys in order, so that two values as written compare by
 * their text. */
function canonical(value) {
	if (Array.isArray(value)) return value.map(canonical);
	if (value && typeof value === 'object') {
		return Object.fromEntries(
			Object.keys(value)
				.sort()
				.map((key) => [key, canonical(value[key])])
		);
	}
	return value;
}

/** Whether two values as written are the same: no value is the same as no value,
 * and the order of the keys of an object does not count. */
export const same = (a, b) => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));

/**
 * What a run used, beside each parameter whose value differs, by its name: `{ value,
 * set }`, `set` false when the run held no value (the default of the task). `now`:
 * the parameters of the draft; `then`: the ones of the step in the workflow of the
 * run (`parametersIn`), or null when the run had no such step: then nothing.
 * `names`: the parameters that the form shows. Both sides are values as written.
 */
export function differences(now, then, names) {
	if (!then) return {};
	const found = {};
	for (const name of names) {
		const [mine, theirs] = [now?.[name], then[name]];
		if (!same(mine, theirs)) found[name] = { value: theirs, set: theirs !== undefined };
	}
	return found;
}

/**
 * The note beside each parameter, by its name: `{ run, value, set, kind }`. With no
 * run that goes on, `kind` is `used`: the value of the last run of the step, where
 * the draft differs (`last`). While a run goes on, `kind` is `uses`: the value of the
 * run that goes on, beside a parameter where the draft differs from it or from the
 * last run. `last` and `active`: `{ number, parameters }`, `parameters` as
 * `parametersIn` gives them; either can be null.
 */
export function notes(now, names, last = null, active = null) {
	const found = {};
	if (active?.parameters) {
		const fromLast = differences(now, last?.parameters ?? null, names);
		const fromActive = differences(now, active.parameters, names);
		for (const name of names) {
			if (!(name in fromLast) && !(name in fromActive)) continue;
			const value = active.parameters[name];
			found[name] = { run: active.number, value, set: value !== undefined, kind: 'uses' };
		}
		return found;
	}
	if (active || !last) return found;
	for (const [name, one] of Object.entries(differences(now, last.parameters, names))) {
		found[name] = { run: last.number, ...one, kind: 'used' };
	}
	return found;
}

/** A value as the page writes it beside a parameter: a number or a text as it is,
 * null as `none`, an object or a list as JSON. */
export function valueText(value, none = 'none') {
	if (value === null) return none;
	if (typeof value === 'string') return value;
	return JSON.stringify(value);
}

/**
 * The outputs of a step that exist and have a preview, for the example output: the
 * nodes that the step made (`owner`), and the ones that the next run makes again for
 * it, which a change of a parameter takes from the step until the run. `nodes`: the
 * records of the dataset; `coming`: the `new` of the preview of the draft; `outputs`:
 * the names of the outputs of the task, in their order; `key`: the key of a node;
 * `shows`: whether a node has a preview. In the order of the outputs, then by path.
 */
export function outputsOf(nodes, step, coming, outputs, key, shows) {
	const again = new Set((coming || []).filter((one) => one.step === step).map(key));
	const order = (node) => {
		const at = outputs.indexOf(node.output);
		return at < 0 ? outputs.length : at;
	};
	return (nodes || [])
		.filter((node) => (node.owner === step || again.has(key(node))) && shows(node))
		.sort((a, b) => order(a) - order(b) || a.path.localeCompare(b.path) || (a.id ?? '').localeCompare(b.id ?? ''));
}

/**
 * The output that the example shows first: a picture before a table, and among them
 * one inside the node of the example of the inputs (`near`, a path), when there is
 * one. Null for no output.
 */
export function firstExample(found, near = null, pictured = ['image', 'label']) {
	const pictures = found.filter((node) => pictured.includes(node.type));
	const pool = pictures.length ? pictures : found;
	const inside = near ? pool.find((node) => node.path === near || node.path.startsWith(`${near}/`)) : null;
	return inside ?? pool[0] ?? null;
}
