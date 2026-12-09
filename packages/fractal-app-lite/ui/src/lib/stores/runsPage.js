// The list of the runs of a project comes in pages, the newest run first. The page
// asks for one run more than it shows: the run that it does not show says that the
// server holds older runs. With no such run, a list of exactly one page would say
// "more" for ever. Pure functions, with tests for `node --test`.

export const PAGE = 50; // the runs of one page
const MOST = 999; // the server gives at most 1000 runs for one request

/** How many of the newest runs the page asks for: as many as it holds, at least a page. */
export const wanted = (held) => Math.min(MOST, Math.max(PAGE, held));

/** The query for the newest `count` runs, and for the next page before a run. */
export const newestQuery = (count) => `?limit=${count + 1}`;
export const olderQuery = (before) => `?limit=${PAGE + 1}&before=${before}`;

const byNumber = (a, b) => b.number - a.number;

/**
 * The list after an answer for the newest `count` runs. `held`: the runs of the page
 * now, and `more`: whether the server holds older ones. The answer: { runs, more }.
 *
 * The page can load older runs while the request is on its way. Then the answer is of
 * fewer runs than the page holds: it brings what changed in the runs that it names,
 * and each new run, and it says nothing about the older ones.
 */
export function putNewest(held, more, answer, count) {
	if (count < held.length) {
		const named = new Map(answer.map((one) => [one.run, one]));
		const known = new Set(held.map((one) => one.run));
		const first = held[0]?.number ?? -Infinity;
		const added = answer.filter((one) => !known.has(one.run) && one.number > first);
		return { runs: [...added, ...held.map((one) => named.get(one.run) ?? one)].sort(byNumber), more };
	}
	return { runs: answer.slice(0, count), more: answer.length > count };
}

/** The list after an answer for the page of older runs. */
export function putOlder(held, answer) {
	const known = new Set(held.map((one) => one.run));
	const added = answer.slice(0, PAGE).filter((one) => !known.has(one.run));
	return { runs: [...held, ...added], more: answer.length > PAGE };
}
