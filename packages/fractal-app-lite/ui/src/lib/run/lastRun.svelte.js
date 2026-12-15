// The last run that ended, whole: its job records and its workflow. The times of its
// jobs give the time of a count of jobs (`times.js`), on the Run button and in the
// workflow view; its workflow says what changed since. The page reads it once for
// each run that ends.
import { api } from '../api.js';
import { stepTimes } from './times.js';

export const lastRun = $state({
	run: null, // the record of the run, with its jobs and its workflow, or null
	times: {} // the seconds of one job of each step in it (`stepTimes`)
});

let asked = null; // the id of the run that the page holds or waits for

/**
 * Follow the runs of the project: when the newest run that ended is another, read
 * it. `runs`: the summaries, the newest first; `shown`: the run record on the page,
 * which saves a request when it is that run.
 */
export function followLastRun(runs, shown = null) {
	const id = (runs || []).find((one) => one.state !== 'active')?.run ?? null;
	if (id === asked) return;
	asked = id;
	// Nothing of the run before stays while the page waits: another project, another run.
	put(null);
	if (!id) return;
	if (shown?.run === id && shown.jobs && shown.workflow && shown.state !== 'active') return put(shown);
	api.get(`/runs/${id}`).then(
		(run) => asked === id && put(run),
		// A failed read is asked again at the next change of the runs.
		() => asked === id && (asked = null)
	);
}

function put(run) {
	lastRun.run = run;
	lastRun.times = stepTimes(run?.jobs);
}
