// The failed jobs of a run in groups by their error message: the jobs that failed for
// one reason are together, under one row with the message and the count. Pure, with
// tests for `node --test`.

/** The message of a failed job: the last line of its error, as the table shows it.
 * Empty when the job says none. */
export const messageOf = (job) => (job.error || '').trim().split('\n').at(-1).trim();

/**
 * The failed jobs in groups: `[{ message, jobs }]`, the largest group first, and
 * groups of one size in the order of their first job. In a group, the jobs keep their
 * order. The jobs that failed with no message are one group, with an empty message.
 */
export function failedGroups(jobs) {
	const found = new Map();
	for (const job of jobs) {
		if (job.state !== 'failed') continue;
		const message = messageOf(job);
		if (!found.has(message)) found.set(message, { message, jobs: [] });
		found.get(message).jobs.push(job);
	}
	// `sort` is stable: groups of one size keep the order of their first job.
	return [...found.values()].sort((a, b) => b.jobs.length - a.jobs.length);
}
