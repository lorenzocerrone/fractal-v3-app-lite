// How far a run is for each step: the jobs that ended, failed and run, of the jobs
// that the step has in the run. The graph fills its boxes with it. Pure, with tests
// for `node --test`.

const over = (job) => job.state === 'done' || job.state === 'failed';

/**
 * The progress of each step of a run, by the id of the step: `{ done, failed,
 * running, waiting, total }`. `run` is a run summary (its `counts` come with each round
 * of the plan); `jobs` are the job records of the run when the page holds them, which
 * follow each job and know the jobs that run. Without them, the jobs that run are not
 * known: the total is the jobs that ended and the ones that wait.
 */
export function stepProgress(run, jobs = null) {
	const found = {};
	const of = (step) => (found[step] ??= { done: 0, failed: 0, running: 0, waiting: 0, total: 0 });
	for (const one of run?.counts || []) {
		const step = of(one.step);
		step.waiting = one.waiting || 0;
		if (!jobs) {
			step.done = one.done || 0;
			step.failed = one.failed || 0;
		}
	}
	for (const job of jobs || []) {
		const step = of(job.step);
		if (job.state === 'done') step.done++;
		else if (job.state === 'failed') step.failed++;
		else if (!over(job)) step.running++;
	}
	for (const step of Object.values(found)) step.total = step.done + step.failed + step.running + step.waiting;
	return found;
}

/** The part of a box that a step fills, from 0 to 1: the jobs that ended, of all. */
export const filled = (progress) => (progress?.total ? (progress.done + progress.failed) / progress.total : 0);
