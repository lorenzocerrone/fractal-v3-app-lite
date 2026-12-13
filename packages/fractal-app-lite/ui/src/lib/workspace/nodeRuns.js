// The runs of a node in the centre (step W3 of the plan of the centre pane), from the
// answer of `GET /datasets/{name}/nodes/runs` (S3): the runs that ran the step of the
// node on its primary node, the newest first, each with the job of that step.

/** The query of the runs of a node: `?path=…&id=…`. */
export function runsQuery(node) {
	const query = new URLSearchParams({ path: node.path });
	if (node.id) query.set('id', node.id);
	return `?${query}`;
}

// The jobs of each step of a run that ended or that wait, from its counts.
const progressOf = (run) => (run.counts || []).map((one) => `${one.done || 0}/${one.failed || 0}/${one.waiting || 0}`).join('.');

/**
 * What makes the page read the runs of a node again: a run that starts or ends, the
 * counts of a run that goes on (a job that ends), and the state of a job of the node
 * in `jobs`, the job records of the run that the page holds. `known`: the ids of the
 * jobs of the node in the last answer.
 */
export function runsSignature(runs, jobs = [], known = new Set()) {
	const said = (runs || []).map(
		(one) => `${one.run}:${one.state}:${one.error ? 1 : 0}${one.state === 'active' ? `:${progressOf(one)}` : ''}`
	);
	for (const job of jobs || []) if (known.has(job.job)) said.push(`${job.job}:${job.state}`);
	return said.join(',');
}

/** The ids of the jobs of an answer of the runs of a node. */
export const jobsOf = (answer) => new Set((answer?.runs || []).flatMap((one) => (one.jobs || []).map((job) => job.job)));

/**
 * The rows of the box "Runs", the newest first: `{ run, number, at, state, job, made }`.
 * `at` is the time of the job (its end, else its start), else of the run. `state` is
 * the state of the job of the run for this node, `job` its id, and `made`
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
			at: job?.ended ?? job?.started ?? one.ended ?? one.started,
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
