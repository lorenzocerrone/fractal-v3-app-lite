// What an agent did in the project on the page: the button of the agent lists it
// (`AgentButton.svelte`). Two sources, merged by `log`: the lines of what the page
// saw, as the lines of `words.js`, which a reload empties; and what the server keeps
// with an author (step A3), read when the page enters the project: the runs (those
// that the page holds), the saved versions, the comparisons, and the last write of
// the workflow. The previews and the earlier writes are in the list only while the
// page that saw them is open.
import { api } from '../api.js';
import { page, path, fail } from '../stores/page.svelte.js';
import { history } from '../stores/runs.svelte.js';
import { lines, pastLines, merge } from './words.js';

export const agent = $state({
	lines: [],
	// What the server keeps, as it answered when the page entered the project.
	kept: { versions: [], comparisons: [], write: null }
});

const KEEP = 50;
let number = 0;
// The project that the answers are for: `forget` counts it, and an answer for a
// project that the page left is dropped.
let entry = 0;

/** Put what one message of the server tells: its `activity`, and what the page
 * read of the workflow for it. */
export function record(entries, change = null) {
	const found = lines(entries, change).map((one) => ({ ...one, id: ++number }));
	if (found.length) agent.lines = [...agent.lines, ...found].slice(-KEEP);
}

/** The page left the project: nothing of it stays. */
export function forget() {
	entry++;
	agent.lines = [];
	agent.kept = { versions: [], comparisons: [], write: null };
}

/** Read what the server keeps of the agents in the project on the page: its saved
 * versions and its comparisons. The runs are the ones that the page holds. */
export async function readKept() {
	if (!page.name) return;
	const mine = entry;
	try {
		const [versions, comparisons] = await Promise.all([
			api.get(path('/versions')),
			// A server of before the comparisons has no such list.
			api.get(path('/comparisons')).catch((error) => {
				if (error.status === 404) return [];
				throw error;
			})
		]);
		if (mine === entry) agent.kept = { ...agent.kept, versions, comparisons };
	} catch (error) {
		if (mine === entry) fail(error);
	}
}

/** The last write of the workflow, as a message of the events says it: { revision,
 * author, time }. The first message, when the page enters, says the one that the
 * server keeps. */
export function lastWrite(write) {
	if (write?.author?.kind === 'agent') agent.kept = { ...agent.kept, write };
}

/** The list of the button: [{ id, action, author, time, text, title, link }], the
 * newest first. */
export function log() {
	const past = pastLines({ runs: history.runs, ...agent.kept }).map((one) => ({ ...one, id: `kept:${one.key}` }));
	return merge(past, agent.lines, KEEP);
}
