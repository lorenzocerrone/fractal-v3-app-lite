// How long a count of jobs takes, from the times of the jobs of the last run, by
// step. A step whose jobs ran in parallel took less than the sum of its jobs: its
// time is the span from the start of its first job to the end of its last, and one
// job of it takes that span over its count. A count of jobs of a step with no time in
// the last run has no time: the page says nothing rather than guess. Pure, with tests
// for `node --test`.

const at = (text) => (text ? new Date(text).getTime() : NaN);

/**
 * The seconds that one job of each step took in a run, by the id of the step: the
 * span of the jobs of the step that started and ended, over their count. `jobs` are
 * the job records of the run. A step with no such job is not in the answer.
 */
export function stepTimes(jobs) {
	const spans = {};
	for (const job of jobs || []) {
		const start = at(job.started);
		const end = at(job.ended);
		if (!job.step || !Number.isFinite(start) || !Number.isFinite(end) || end < start) continue;
		const span = (spans[job.step] ??= { start, end, count: 0 });
		span.start = Math.min(span.start, start);
		span.end = Math.max(span.end, end);
		span.count++;
	}
	return Object.fromEntries(
		Object.entries(spans).map(([step, span]) => [step, (span.end - span.start) / 1000 / span.count])
	);
}

/**
 * The seconds that a count of jobs takes, or null. `counts`: the jobs by the id of
 * their step; `times`: the seconds of one job of each step (`stepTimes`). Null when a
 * step with jobs has no time, and when there is no job at all.
 */
export function timeOf(counts, times) {
	let total = 0;
	let any = false;
	for (const [step, count] of Object.entries(counts || {})) {
		if (!count) continue;
		if (!(step in (times || {}))) return null;
		total += count * times[step];
		any = true;
	}
	return any ? total : null;
}

/** The jobs of each step in the answer of a preview: the ones that start now and the
 * ones that wait for them, as the Run button counts them. */
export const planCounts = (answer) =>
	Object.fromEntries((answer?.preview?.steps || []).map((step) => [step.step, (step.jobs || 0) + (step.waiting || 0)]));

/** A time in words, to ten seconds: "30 s", "2 min 50", "1 h 5 min". Empty for null. */
export function duration(seconds) {
	if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return '';
	if (seconds < 59.5) return `${Math.max(1, Math.round(seconds))} s`;
	let minutes = Math.floor(seconds / 60);
	let rest = Math.round((seconds - minutes * 60) / 10) * 10;
	if (rest === 60) [minutes, rest] = [minutes + 1, 0];
	if (minutes < 60) return rest ? `${minutes} min ${rest}` : `${minutes} min`;
	return hours(seconds);
}

/** A time in words, to the minute: "40 s", "6 min", "1 h 5 min". Empty for null. */
export function roughly(seconds) {
	if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return '';
	if (seconds < 59.5) return `${Math.max(1, Math.round(seconds))} s`;
	if (seconds < 3570) return `${Math.max(1, Math.round(seconds / 60))} min`;
	return hours(seconds);
}

function hours(seconds) {
	let whole = Math.floor(seconds / 3600);
	let minutes = Math.round((seconds - whole * 3600) / 60);
	if (minutes === 60) [whole, minutes] = [whole + 1, 0];
	return minutes ? `${whole} h ${minutes} min` : `${whole} h`;
}
