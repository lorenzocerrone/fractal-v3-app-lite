// The lens of the dataset pane: the question that the tree answers with its marks.
// The editor and the runs change it, so it is not of the pane alone.
import { set } from './layout.svelte.js';

export const lens = $state({
	kind: 'next', // 'next', 'in', 'out', 'run' or 'all': see `workspace/lens.js`
	argument: null, // for 'in': one node argument of the step, or each of them
	only: false // the tree holds the marked nodes only, with the nodes above them
});

/** Look at the dataset through a lens, from another pane: the dataset pane opens. */
export function look(kind, argument = null) {
	lens.kind = kind;
	lens.argument = argument;
	set('datasetFolded', false);
}
