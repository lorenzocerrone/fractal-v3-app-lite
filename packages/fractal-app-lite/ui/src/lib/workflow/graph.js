// The graph of a workflow in two layers: its shape (the scans, the steps and the
// edges between them), which the layout reads, and what is laid over it (the state
// of each step, the progress of a run, the marks), which changes at each live update
// and never runs the layout again. Pure functions, with tests for `node --test`.
import { layout } from './layout.js';
import { stepProgress } from '../run/progress.js';

/**
 * The shape of a workflow, as a string: the ids of its scans and of its steps, in
 * their order, and the edges between them (`graphEdges`). Two workflows that differ
 * only in values, names or states have the same shape: the page lays out a graph
 * again only when its shape changes.
 */
export function graphShape(workflow, edges) {
	return JSON.stringify({
		scans: (workflow?.scans || []).map((scan) => scan.id),
		steps: (workflow?.steps || []).map((step) => step.id),
		edges: edges.map((edge) => [edge.from, edge.to])
	});
}

/** The drawing of a shape (`graphShape`), with the sizes of `layout`. Each node
 * has its id, `scan` for a scan, and its place. */
export function drawShape(shape, size) {
	const { scans, steps, edges } = JSON.parse(shape);
	return layout(
		[...scans.map((id) => ({ id, scan: true })), ...steps.map((id) => ({ id, scan: false }))],
		edges.map(([from, to]) => ({ from, to })),
		size
	);
}

/** The shape at the end of an edge, by the type of what goes through it: a dot for
 * an image, a ring for a label, a square for a table; with no such type, the
 * arrowhead. */
export const endShape = (type) => ({ image: 'dot', label: 'ring', table: 'square' })[type] ?? 'arrow';

/**
 * What a run says on the graph: `{ active, steps }`. `steps` is the progress of each
 * step (`stepProgress`) in the active run, with its job records when the page holds
 * them (`run`); else in the last run, for the jobs that failed in it. `active` says
 * whether a run goes on.
 */
export function runProgress(runs, run) {
	const active = (runs || []).find((one) => one.state === 'active') ?? null;
	const shown = active ?? runs?.[0];
	if (!shown) return { active: false, steps: {} };
	const jobs = run?.run === shown.run ? run.jobs || (active ? [] : null) : null;
	return { active: Boolean(active), steps: stepProgress(shown, jobs) };
}

/**
 * The state of a step on its card, a key of `STATES` of `words.js`, or null. `now`:
 * its progress in the run of `runProgress`; `active`: whether that run goes on;
 * `state`: the step in the preview. During a run, `running` while jobs of it run,
 * and `queued` while its jobs wait for others; `failed` when jobs of it failed in
 * the run on the page; otherwise what the next run does for it.
 */
export function cardState(active, now, state) {
	if (active && now?.running) return 'running';
	if (active && now?.total && now.done + now.failed < now.total) return 'queued';
	if (now?.failed) return 'failed';
	if (!state) return null;
	if (state.refused) return 'refused';
	if (state.jobs) return 'torun';
	if (state.waiting) return 'queued';
	if (state.blocked) return 'blocked';
	if (state.closed || state.exist) return 'exists';
	return null;
}
