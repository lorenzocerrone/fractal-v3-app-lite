// The step that made a node, for its colour and its name: in the tree and in the node
// view. Pure, with tests for `node --test`.

/**
 * The place of the step that made a node among `steps` (the steps of the workflow),
 * or -1. The server names the owner of a node that the workflow requires now; a node
 * that the next run makes again has none, and its task tells the step, when one step
 * of the workflow has that task (as the engine reads it). A scan, or no step: -1.
 */
export function madeBy(node, steps = []) {
	const at = steps.findIndex((step) => step.id === node?.owner);
	if (at >= 0) return at;
	const task = node?.provenance?.task;
	if (!task) return -1;
	const same = steps.flatMap((step, index) =>
		step.task?.package === task.package && step.task?.name === task.name ? [index] : []
	);
	return same.length === 1 ? same[0] : -1;
}

/**
 * The nodes that the job of a node took, as its provenance names them: the primary
 * one first, then the others, each with the name of its argument.
 */
export function inputsOf(node) {
	const provenance = node?.provenance;
	if (!provenance?.primary) return [];
	const found = [{ name: provenance.primary.name, ...provenance.primary }];
	for (const [name, bound] of Object.entries(provenance.secondary || {})) {
		for (const one of Array.isArray(bound) ? bound : bound ? [bound] : []) found.push({ name, ...one });
	}
	return found.filter((one) => one.path != null);
}
