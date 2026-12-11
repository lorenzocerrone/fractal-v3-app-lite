// The states of a node, a job and a step, in the one scale of the page. Each has a
// colour in `app.css` (`--state-<name>` and `--state-<name>-soft`); the words of a
// state are not here, they are the page's (`lib/words.js`). Pure, with tests for
// `node --test`.

/** The states, in the order of a legend: what is there, what the next run does,
 * what a run is doing, and what goes wrong. */
export const STATES = ['exists', 'new', 'rerun', 'queued', 'running', 'blocked', 'failed', 'deleted'];

/** Whether a name is one of the states. */
export const isState = (name) => STATES.includes(name);

/** The colours of a state, as CSS values: `{ strong, soft }`. An unknown state has
 * the colours of the quiet text, so a mistake shows as grey and not as a colour
 * that means something. */
export function stateColours(name) {
	if (!isState(name)) return { strong: 'var(--muted)', soft: 'var(--page)' };
	return { strong: `var(--state-${name})`, soft: `var(--state-${name}-soft)` };
}
