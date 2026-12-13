// Which nodes a run of an agent made (step A5 of the plan of the centre pane, boards S
// and T10): a node knows the run that made it (its `job_mark`), and a run has its
// author. The page asks nothing more: it reads the runs that it holds. Pure functions,
// with tests for `node --test`.
import { authorMark } from '../versions/versions.js';

/** The runs of an agent among `runs` (summaries with their `author`): the name of the
 * agent, by the id of the run. A run of a person is not in it. */
export function agentRuns(runs = []) {
	const found = new Map();
	for (const one of runs || []) {
		const mark = authorMark(one?.author);
		if (mark.kind === 'agent') found.set(one.run, mark.label);
	}
	return found;
}

/** The name of the agent whose run made `node`, from `agentRuns`, or null: a node of a
 * run of a person, of a probe of a scan, of a run that the page does not hold, or a
 * node that the next run creates. */
export const agentOf = (node, agents) => (node && !node.ghost && node.job_mark ? (agents.get(node.job_mark.run) ?? null) : null);

/** The name of the agent whose run made `node`, in the node view: from `held`, the runs
 * that the page holds, else from `answer`, the runs of the node that the server gives
 * (`GET /datasets/{name}/nodes/runs`, each with its author), for a run older than the
 * ones that the page holds. Null for a run of a person, or a run that neither names. */
export const agentOfNode = (node, held = [], answer = null) =>
	agentOf(node, agentRuns([...(held || []), ...(answer?.runs || [])]));
