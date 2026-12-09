// A new step and a new scan of a workflow, with values that make them valid soon.
// Pure functions, with tests for `node --test`. `taskOf(ref, kind)` gives the task
// definition of a task reference, or null.

/** A value for each required parameter of a schema. */
export function defaults(schema) {
	const values = {};
	for (const [name, property] of Object.entries(schema?.properties || {})) {
		if (property.default !== undefined) values[name] = property.default;
		else if ((schema.required || []).includes(name)) {
			values[name] = property.type === 'string' ? name.replace(/_name$/, '') : 0;
		}
	}
	return values;
}

export function uniqueId(base, taken) {
	let id = base;
	let number = 1;
	while (taken.includes(id)) id = `${base}_${++number}`;
	return id;
}

export const pretty = (name) => name.replaceAll('_', ' ').replace(/^./, (letter) => letter.toUpperCase());

const idsOf = (draft) => [...(draft.scans || []).map((one) => one.id), ...(draft.steps || []).map((one) => one.id)];

/**
 * An entry for the primary node argument of a new step at the place `at`: the
 * nearest earlier output with the type that the task accepts, of a step first and
 * of a scan then.
 */
export function guess(draft, task, at, taskOf) {
	const accepts = task.primary.accepts;
	const fits = (output) => output.type === accepts.type && (!accepts.role || output.role === accepts.role);
	for (const step of (draft.steps || []).slice(0, at).reverse()) {
		for (const [name, output] of Object.entries(taskOf(step.task, 'tasks')?.outputs || {})) {
			if (fits(output)) return [{ step: step.id, output: name }];
		}
	}
	for (const one of draft.scans || []) {
		for (const [name, output] of Object.entries(taskOf(one.task, 'scan_tasks')?.outputs || {})) {
			if (fits(output)) return [{ scan: one.id, output: name }];
		}
	}
	return [];
}

/** A step of the task `entry` ({ ref, task }) for the place `at` of the steps. */
export function newStep(draft, entry, at, taskOf) {
	return {
		id: uniqueId(entry.task.name, idsOf(draft)),
		name: pretty(entry.task.name),
		task: entry.ref,
		parameters: defaults(entry.task.parameters),
		primary: { from: guess(draft, entry.task, at, taskOf) }
	};
}

export function newScan(draft, entry) {
	return {
		id: uniqueId(entry.task.name, idsOf(draft)),
		task: entry.ref,
		parameters: defaults(entry.task.parameters)
	};
}
