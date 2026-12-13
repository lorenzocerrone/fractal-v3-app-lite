// The runs of a node in the centre (step W3 of the plan of the centre pane), from the
// answer of `GET /datasets/{name}/nodes/runs` (S3): the runs that ran the step of the
// node on its primary node, the newest first, each with the job of that step.

/** The query of the runs of a node: `?path=…&id=…`. */
export function runsQuery(node) {
	const query = new URLSearchParams({ path: node.path });
	if (node.id) query.set('id', node.id);
	return `?${query}`;
}

/** What makes the page read the runs of a node again: a run that starts or ends. */
export const runsSignature = (runs) => (runs || []).map((one) => `${one.run}:${one.state}:${one.error ? 1 : 0}`).join(',');

/**
 * The rows of the box "Runs", the newest first: `{ run, number, at, state, job, made }`.
 * `state` is the state of the job of the run for this node, `job` its id, and `made`
 * whether it is the job that made the node. With no answer, or an answer with no run,
 * the row of `last`, the run of the page that made the node, with no job state.
 */
export function runRows(answer, node, last = null) {
	const mark = node?.job_mark?.job ?? null;
	const runs = answer?.runs || [];
	if (!runs.length) {
		if (!last) return [];
		return [{ run: last.run, number: last.number, at: last.ended ?? last.started, state: null, job: mark, made: true }];
	}
	return runs.map((one) => {
		const jobs = one.jobs || [];
		const job = jobs.find((each) => each.job === mark) ?? jobs.at(-1) ?? null;
		return {
			run: one.run,
			number: one.number,
			at: one.ended ?? one.started,
			state: job?.state ?? null,
			job: job?.job ?? null,
			made: Boolean(mark && job?.job === mark)
		};
	});
}

/**
 * What the answer says of a step that was renamed: `gone`, the id of the step that
 * made the node when the workflow has no step of that id now; `others`, the runs of
 * the step under another id, by that id: `[{ step, runs: [{ run, number }] }]`. Null
 * when it says nothing.
 */
export function renameOf(answer) {
	if (!answer) return null;
	const gone = answer.in_workflow === false ? answer.step : null;
	const others = [];
	for (const one of answer.other_ids || []) {
		let group = others.find((each) => each.step === one.step);
		if (!group) others.push((group = { step: one.step, runs: [] }));
		group.runs.push({ run: one.run, number: one.number });
	}
	return gone || others.length ? { gone, others } : null;
}
