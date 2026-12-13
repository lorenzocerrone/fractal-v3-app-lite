// What the polite status region of the status line says of an agent: its new
// actions, after the ones that it said already. A pure function, with tests for
// `node --test`.

/** The actions that the status line says in its own words: a run that starts, a
 * comparison that comes. */
const OWN = ['run', 'comparison'];

/**
 * The news in the lines of `agent/activity.svelte.js`: { text, last }. `after`: the
 * id of the last line that was heard. `text`: the newest new line ("Claude added the
 * step Trial"), or '' when there is none to say; `last`: the id to hear from next.
 */
export function newsOf(lines, after = 0) {
	const fresh = lines.filter((one) => one.id > after);
	const last = fresh.length ? fresh.at(-1).id : after;
	const told = fresh.filter((one) => !OWN.includes(one.action)).at(-1);
	return { text: told ? `${told.author} ${told.text}` : '', last };
}
