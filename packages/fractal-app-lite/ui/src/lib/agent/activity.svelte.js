// What an agent did in the project on the page, as the lines of `words.js`: the
// button of the agent lists them (`AgentButton.svelte`). Nothing of it stays after a
// reload.
import { lines } from './words.js';

export const agent = $state({ lines: [] });

const KEEP = 50;
let number = 0;

/** Put what one message of the server tells: its `activity`, and what the page
 * read of the workflow for it. */
export function record(entries, change = null) {
	const found = lines(entries, change).map((one) => ({ ...one, id: ++number }));
	if (found.length) agent.lines = [...agent.lines, ...found].slice(-KEEP);
}

export function forget() {
	agent.lines = [];
}
