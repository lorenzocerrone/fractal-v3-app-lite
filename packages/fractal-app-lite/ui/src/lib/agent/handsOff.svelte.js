// "Hands off" (step A6): while the person has it on, the server refuses the writes
// and the runs of an agent in the project, and tells the agent why; the agent still
// reads and previews. It is of the project, not of the window: the page reads it
// from the server (the entry of the project in the list of the projects, and each
// message of its events, `stores/live.js`), and sets it with a request of a person.
// The switch is at the foot of the list of the button of the agent.
import { api } from '../api.js';
import { page, path, fail } from '../stores/page.svelte.js';
import { catalog } from '../stores/catalog.svelte.js';

// What the server said last, and of which project.
const heardOf = $state({ dataset: null, on: false });
// A request of the switch on its way.
export const handsOff = $state({ sending: false });

/** A message of the events says the flag: `on`, of the project on the page. */
export function heard(on) {
	if (!page.name || typeof on !== 'boolean') return;
	heardOf.dataset = page.name;
	heardOf.on = on;
}

/** Whether "Hands off" is on in the project on the page. Before the first message of
 * its events, the entry of the project in the list of the projects says it. */
export function isHandsOff() {
	if (!page.name) return false;
	if (heardOf.dataset === page.name) return heardOf.on;
	return Boolean(catalog.datasets.find((one) => one.name === page.name)?.hands_off);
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
