// The colours that a person picked for the steps and the scans of the project, by
// id. They are of the project, in the database of the application, and not of the
// workflow: no write of the workflow, no version and no export holds them. The page
// reads them in each message of the events of the project (`stores/live.js`), and
// gives them to the document as variables (`ui/steps.js`), so that every view that
// shows the colour of a step shows the pick.
import { api } from '../api.js';
import { page, path, fail } from './page.svelte.js';
import { picksStyle } from '../ui/steps.js';

/** `map`: id → name of the palette, of the project on the page. */
export const colours = $state({ map: {} });

const STYLE = 'picked-colours';

function show(map) {
	if (typeof document === 'undefined') return;
	let style = document.getElementById(STYLE);
	if (!style) {
		style = document.createElement('style');
		style.id = STYLE;
		document.head.append(style);
	}
	const text = picksStyle(map);
	if (style.textContent !== text) style.textContent = text;
}

/** A message of the events says the colours of the project on the page. */
export function heardColours(map) {
	if (!page.name || !map || typeof map !== 'object') return;
	colours.map = map;
	show(map);
}

/** The page left the project. */
export function forgetColours() {
	colours.map = {};
	show({});
}

/** The person picks the colour of a step or a scan: a name of the palette, or null
 * for the colour by the order. The answer of the server is what the page shows. */
export async function pickColour(id, name) {
	if (!page.name) return;
	const dataset = page.name;
	try {
		const answer = await api.put(path('/colours'), { id, colour: name });
		if (page.name === dataset) heardColours(answer.colours);
	} catch (error) {
		if (page.name === dataset) fail(error);
	}
}
