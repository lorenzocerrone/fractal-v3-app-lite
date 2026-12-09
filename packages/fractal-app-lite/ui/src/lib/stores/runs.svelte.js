// The runs of the dataset on the page, the run that the page shows with its jobs,
// and the log of one job.
import { api } from '../api.js';

export const history = $state({
	runs: [], // the summaries of the runs that the page read, the newest first
	more: false, // the server holds older runs than these
	run: null // the run record on the page, with its jobs
});

export const PAGE = 50; // the runs of one page

/** The query of the newest runs: as many as the page shows already, at least a page. */
export const runsQuery = () => `?limit=${Math.max(PAGE, history.runs.length)}`;

/** The runs that the server gave for ``runsQuery``. */
export function putRuns(runs) {
	history.more = runs.length >= Math.max(PAGE, history.runs.length);
	history.runs = runs;
}

/** The next page: the runs older than the last one on the page. */
export async function moreRuns(dataset) {
	const last = history.runs.at(-1);
	if (!last) return;
	const page = await api.get(
		`/datasets/${encodeURIComponent(dataset)}/runs?limit=${PAGE}&before=${last.number}`
	);
	const seen = new Set(history.runs.map((one) => one.run));
	history.runs = [...history.runs, ...page.filter((one) => !seen.has(one.run))];
	history.more = page.length === PAGE;
}

// The page asks for one run at a time: an answer for an earlier one is dropped.
let asked = 0;

export const showRun = async (id) => {
	const mine = ++asked;
	const run = await api.get(`/runs/${id}`);
	if (mine === asked) history.run = run;
};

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
