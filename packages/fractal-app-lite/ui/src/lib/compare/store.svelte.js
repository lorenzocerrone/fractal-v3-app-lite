// The comparisons of the dataset on the page, the open ones and the chosen ones, for
// the views that show them: a comparison in the centre and the table of the history.
// A view follows them while it is on the page: the list is read when it opens, and
// again each time the page reads the comparisons that wait (`asks.open`), which it
// does on each news of the server (`stores/live.js`): one that is opened or chosen,
// here, by an agent or in another window.
import { untrack } from 'svelte';
import { api } from '../api.js';
import { page, path, fail } from '../stores/page.svelte.js';
import { asks, readComparisons } from '../versions/store.svelte.js';

export const compared = $state({
	dataset: null, // the dataset of the list
	all: null // the comparisons in the order in which they were opened; null: not read yet
});

let reads = 0;

/** Read the comparisons of the dataset on the page again. */
export async function readAllComparisons() {
	const name = page.name;
	if (!name) return;
	const mine = ++reads;
	try {
		const all = await api.get(path('/comparisons'));
		if (mine !== reads || name !== page.name) return;
		[compared.dataset, compared.all] = [name, all];
	} catch (error) {
		if (mine === reads && name === page.name) fail(error);
	}
}

/** The comparisons of the page, when they are of the dataset on the page; else null. */
export const comparisonsHeld = () => (compared.dataset === page.name ? compared.all : null);

/** A comparison changed here (a choice, a new one): the list has it, and the line of
 * the comparisons that wait reads again. */
export function putComparison(one) {
	if (compared.dataset !== page.name || !compared.all) return;
	const at = compared.all.findIndex((other) => other.id === one.id);
	compared.all = at < 0 ? [...compared.all, one] : compared.all.with(at, one);
	readComparisons();
}

/** For a component that shows the comparisons: its effect reads the list when the
 * dataset changes, and after each read of the ones that wait. */
export function followComparisons() {
	$effect(() => {
		void [page.name, asks.open];
		untrack(readAllComparisons);
	});
}
