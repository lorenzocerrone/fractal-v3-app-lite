// The colour of a step: the one that a person picked for it, or else, by its place
// in the workflow, one of the seven of `app.css` (`--step-1` … `--step-7`), again
// from the first after the seventh: the name of a step is always beside its colour.
// A scan has the colour that a person picked for it, or else the grey of a scan.
//
// A pick is of the project (`stores/colours.svelte.js`): the page holds it as a
// variable of the document, `--pick-<id>`, that has one of the colours of the palette
// (`--palette-<name>` in `app.css`). So a colour here is a `var()` with the colour by
// the order behind it, and no view asks whether a step has a pick.
// Pure, with tests for `node --test`.

export const STEP_COLOURS = 7;

/** The names of the palette that a person picks from, in the order of the swatches:
 * the seven of the order first, then stronger ones, then the grey of a scan. Each is
 * `--palette-<name>` in `app.css`. No teal, near the petrol of what runs, and no
 * lilac, near the violet of an agent. */
export const PALETTE = ['sand', 'sage', 'rose', 'slate', 'terracotta', 'olive', 'mauve', 'ochre', 'green', 'pink', 'blue', 'moss', 'plum', 'brown', 'grey'];

/** The name of the variable that holds the pick of a step or a scan: its id, with
 * each letter that a name of CSS cannot have as `_` and its code. */
export function pickVariable(id) {
	const safe = [...String(id)].map((letter) => (/[A-Za-z0-9-]/.test(letter) ? letter : `_${letter.codePointAt(0).toString(16)}`)).join('');
	return `--pick-${safe}`;
}

/** The style that gives each pick of `colours` (id → name of the palette) to the
 * document. A name that the palette does not have is no pick. */
export function picksStyle(colours = {}) {
	const lines = Object.entries(colours || {})
		.filter(([, name]) => PALETTE.includes(name))
		.map(([id, name]) => `${pickVariable(id)}: var(--palette-${name});`);
	return lines.length ? `:root { ${lines.join(' ')} }` : '';
}

const picked = (id, other) => (id == null ? other : `var(${pickVariable(id)}, ${other})`);

/** The colour of the step at `index` (0 for the first step), as a CSS value; with
 * `id`, the id of the step, the colour that a person picked for it comes first. */
export function stepColour(index, id = null) {
	const at = Number.isInteger(index) && index >= 0 ? index % STEP_COLOURS : 0;
	return picked(id, `var(--step-${at + 1})`);
}

/** The colour of a step by its id, in a workflow: the place of the step among
 * `workflow.steps`. A step that is not there has the quiet colour. */
export function stepColourOf(workflow, id) {
	const index = (workflow?.steps || []).findIndex((step) => step.id === id);
	return index < 0 ? 'var(--muted)' : stepColour(index, id);
}

/** The colour of a scan, by its id: its pick, or the grey of a scan. */
export function scanColour(id = null) {
	return picked(id, 'var(--offer)');
}
