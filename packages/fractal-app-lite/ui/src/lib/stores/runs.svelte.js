// The runs of the dataset on the page, the run that the page shows with its jobs,
// and the log of one job.
import { api } from '../api.js';
import { wanted, newestQuery, olderQuery, putNewest, putOlder } from './runsPage.js';

export const history = $state({
	runs: [], // the summaries of the runs that the page read, the newest first
	more: false, // the server holds older runs than these
	run: null // the run record on the page, with its jobs
});

/**
 * A request for the newest runs: as many as the page shows already, at least a page.
 * `query` is of the request, and `put` takes its answer. See `runsPage.js`.
 */
export function newestRuns() {
	const count = wanted(history.runs.length);
	return {
		query: newestQuery(count),
		put(answer) {
			const found = putNewest($state.snapshot(history.runs), history.more, answer, count);
			history.runs = found.runs;
			history.more = found.more;
		}
	};
}

/** The next page: the runs older than the last one on the page. */
export async function moreRuns(dataset) {
	const last = history.runs.at(-1);
	if (!last) return;
	const answer = await api.get(`/datasets/${encodeURIComponent(dataset)}/runs${olderQuery(last.number)}`);
	const found = putOlder($state.snapshot(history.runs), answer);
	history.runs = found.runs;
	history.more = found.more;
}

// The page asks for one run at a time: an answer for an earlier one is dropped.
let asked = 0;

export const showRun = async (id) => {
	const mine = ++asked;
	const run = await api.get(`/runs/${id}`);
	if (mine === asked) history.run = run;
};

/**
 * Read the run on the page again: something changed in the dataset. This asks for
 * no other run, so the answer counts only when the page still shows that run and
 * asked for no other one in the meantime. Without this, a late answer brings back
 * the run that the user just left.
 */
export async function readRunAgain() {
	const id = history.run?.run;
	if (!id) return;
	const mine = asked;
	const run = await api.get(`/runs/${id}`);
	if (mine === asked && history.run?.run === id) history.run = run;
}

/** No run on the page, and no answer for one on its way. */
export function noRun() {
	asked++;
	history.run = null;
}

/** A run summary from the server: in the list, and in the run on the page. */
export function putRun(summary) {
	const at = history.runs.findIndex((one) => one.run === summary.run);
	if (at >= 0) history.runs[at] = summary;
	else history.runs = [summary, ...history.runs];
	if (history.run?.run === summary.run) history.run = { ...history.run, ...summary };
}

/** A job record from the server, for the run on the page. */
export function putJob(job) {
	if (history.run?.run !== job.run) return;
	const jobs = history.run.jobs || [];
	const at = jobs.findIndex((one) => one.job === job.job);
	if (at >= 0) jobs[at] = job;
	else history.run.jobs = [...jobs, job];
}

export const jobLog = (job) => api.get(`/jobs/${job}/log`);

/** A part of the log of a job: from ``start``, or its end when ``start`` is null. */
export const logPart = (job, start = null) =>
	api.get(`/jobs/${job}/log/part${start === null ? '' : `?start=${start}`}`);

export const ended = (job) => job.state === 'done' || job.state === 'failed';

/** Why a run stopped with an error, in words; empty for a run with no error. */
export function failure(run) {
	if (!run?.error) return '';
	return run.error_kind === 'framework' ? 'The framework failed' : 'The application failed';
}
