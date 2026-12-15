// The views of the centre, by the kind of `show` (`stores/query.js`). Each view says
// whether it is built: a step that builds one sets `filled` in its own file, and
// neither this list nor the switch (`workspace/EditorPane.svelte`) changes. The step
// editor is the view of the kind `step`, and of every kind whose view is not built.
import WorkflowView, { filled as workflow } from './WorkflowView.svelte';
import RunView, { filled as run } from './RunView.svelte';
import NodeView, { filled as node } from './NodeView.svelte';
import HistoryView, { filled as history } from './HistoryView.svelte';
import ChangesView, { filled as changes } from './ChangesView.svelte';
import ComparisonView, { filled as comparison } from './ComparisonView.svelte';

export const VIEWS = {
	workflow: WorkflowView,
	run: RunView,
	node: NodeView,
	history: HistoryView,
	changes: ChangesView,
	comparison: ComparisonView
};

/** The kinds whose view is built. */
export const FILLED = Object.entries({ workflow, run, node, history, changes, comparison })
	.filter(([, built]) => built)
	.map(([kind]) => kind);
