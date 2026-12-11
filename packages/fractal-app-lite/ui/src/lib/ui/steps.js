// The colour of a step: by its place in the workflow, one of the eight of `app.css`
// (`--step-1` … `--step-8`), again from the first after the eighth. Pure, with tests
// for `node --test`.

export const STEP_COLOURS = 8;

/** The colour of the step at `index` (0 for the first step), as a CSS value. */
export function stepColour(index) {
	const at = Number.isInteger(index) && index >= 0 ? index % STEP_COLOURS : 0;
	return `var(--step-${at + 1})`;
}

/** The colour of a step by its id, in a workflow: the place of the step among
 * `workflow.steps`. A step that is not there has the quiet colour. */
export function stepColourOf(workflow, id) {
	const index = (workflow?.steps || []).findIndex((step) => step.id === id);
	return index < 0 ? 'var(--muted)' : stepColour(index);
}
