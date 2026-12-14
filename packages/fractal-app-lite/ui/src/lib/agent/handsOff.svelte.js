// "Hands off" (step A6): while the person has it on, the server refuses the writes
// and the runs of an agent in the project, and tells the agent why; the agent still
// reads and previews. It is of the project, not of the window: the page reads it in
// each message of the events of the project (`stores/live.js`), and sets it with a
// request of a person. The switch is at the foot of the list of the button of the
// agent.
import { api } from '../api.js';
import { page, path, fail } from '../stores/page.svelte.js';

// What the server said last, and of which project; null before the first message of
// the events of this entry into the project. The list of the projects is no source:
// at a reload it is not in yet when the page has the project, and on a return to a
// project it holds what the page read the time before.
const heardOf = $state({ dataset: null, on: null });
// A request of the switch on its way.
export const handsOff = $state({ sending: false });

/** A message of the events says the flag: `on`, of the project on the page. */
export function heard(on) {
	if (!page.name || typeof on !== 'boolean') return;
	heardOf.dataset = page.name;
	heardOf.on = on;
}

/** The page left the project: what it heard of the flag is no longer known. */
export function forgetHandsOff() {
	heardOf.dataset = null;
	heardOf.on = null;
}

/** Whether "Hands off" is on in the project on the page: true, false, or null while
 * the page does not know it yet (before the first message of the events). */
export function isHandsOff() {
	if (!page.name || heardOf.dataset !== page.name) return null;
	return heardOf.on;
}

/** The person sets it on or off. The answer of the server is what the page shows. */
export async function setHandsOff(on) {
	if (!page.name || handsOff.sending) return;
	const name = page.name;
	handsOff.sending = true;
	try {
		const answer = await api.put(path('/hands-off'), { on });
		if (page.name === name) heard(answer.hands_off);
	} catch (error) {
		if (page.name === name) fail(error);
	} finally {
		handsOff.sending = false;
	}
}
