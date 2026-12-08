// The runs of the dataset on the page, the run that the page shows with its jobs,
// and the log of one job.
import { api } from '../api.js';

export const history = $state({
	runs: [], // the summaries of the runs, the newest first
	run: null // the run record on the page, with its jobs
});

export const showRun = async (id) => {
	history.run = await api.get(`/runs/${id}`);
};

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
