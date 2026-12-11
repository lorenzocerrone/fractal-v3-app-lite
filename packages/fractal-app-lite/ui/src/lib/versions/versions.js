// The named versions of a workflow, and the comparisons that wait for a person, in
// words. A version is one that a person or an agent saved under a name, or the copy
// of the workflow that a run holds; the server lists them the newest first. Pure
// functions, with tests for `node --test`.
import { VERSIONS, ASKS } from '../words.js';
import { diff, changeWords } from '../workflow/diff.js';

/** Who made a version: { kind: 'person' | 'agent' | 'run', label, title }. An author
 * that the page does not know is a person's: a request without a name is one. */
export function authorMark(author) {
	if (author?.kind === 'agent') {
		const name = author.name || VERSIONS.agent;
		return { kind: 'agent', label: name, title: VERSIONS.agentTitle(name) };
	}
	if (author?.kind === 'run') return { kind: 'run', label: VERSIONS.run, title: VERSIONS.runTitle };
	return { kind: 'person', label: VERSIONS.person, title: VERSIONS.personTitle };
}

/** The changes from a version to the workflow of now, as phrases with no subject
 * ("added the step Trial"): what was done since the version. Empty: the same. */
export const sinceWords = (version, now) => changeWords(diff(version, now));

/** The time of a version: the clock for today, and the day before it for another. */
export function when(text, today = new Date()) {
	if (!text) return '';
	const time = new Date(text);
	const clock = time.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
	if (time.toDateString() === today.toDateString()) return clock;
	return `${time.toLocaleDateString([], { day: 'numeric', month: 'short' })} ${clock}`;
}

/** The address of the page of a comparison, or of the comparisons of a dataset with
 * no `id`: the page of `routes/compare/[name]`. */
export function compareAddress(dataset, id = null) {
	const page = `/compare/${encodeURIComponent(dataset)}`;
	return id ? `${page}?id=${encodeURIComponent(id)}` : page;
}

/**
 * What the page offers for the comparisons that wait for a choice, the ones that the
 * person put aside left out: { text, title, href, ids }, or null when none waits.
 * One comparison opens itself; more open the list of them.
 */
export function offer(dataset, open, aside = []) {
	const waiting = open.filter((one) => one.state === 'open' && !aside.includes(one.id));
	if (!waiting.length) return null;
	if (waiting.length === 1) {
		const [one] = waiting;
		const who = one.author?.kind === 'agent' && one.author.name ? one.author.name : null;
		return {
			text: ASKS.one(who),
			title: one.question || '',
			question: one.question || '',
			href: compareAddress(dataset, one.id),
			ids: [one.id]
		};
	}
	return {
		text: ASKS.many(waiting.length),
		title: waiting.map((one) => one.question).filter(Boolean).join('\n'),
		question: '',
		href: compareAddress(dataset),
		ids: waiting.map((one) => one.id)
	};
}
