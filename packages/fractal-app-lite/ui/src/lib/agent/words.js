// What an agent did in a project, as sentences for a person: "Claude added the step
// Segment nuclei", "Claude previewed: 2 jobs, nothing blocked", "Claude changed the
// title of the project". The server tells each request of an agent (`activity` in a
// message of the events); the words of a write come from the diff of the workflow
// before and after it. Pure functions, with tests for `node --test`.
import { counted, AGENT, AGENT_PROJECT } from '../words.js';
import { diff, changeWords } from '../workflow/diff.js';

/** Who did it: the name of an agent, or a person of another window. */
export const authorName = (author) => (author?.kind === 'agent' && author.name ? author.name : 'Someone');

const many = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

/** The numbers of a preview, as the Run button says them: the jobs of a run are the
 * ones that start now and the ones that wait for them, and the title tells them apart. */
export function previewWords(detail) {
	const what = detail.draft ? 'previewed a draft' : 'previewed';
	if (detail.error) return { text: `${what}: the workflow is not valid`, title: detail.error };
	const now = detail.jobs ?? 0;
	const waiting = detail.waiting ?? 0;
	const parts = [many(now + waiting, 'job')];
	parts.push(detail.blocked ? counted(detail.blocked, 'blocked') : 'nothing blocked');
	if (detail.refused) parts.push(counted(detail.refused, 'refused'));
	return { text: `${what}: ${parts.join(', ')}`, title: waiting ? `${now} start now, ${waiting} wait for them` : '' };
}

/** At most this many changes of one write are in the line; the others are in its title. */
const SHOWN = 2;

/** A write, from the workflow before it and after it; null when the two say the same. */
export function writeWords(before, after) {
	const phrases = changeWords(diff(before, after));
	if (!phrases.length) return null;
	const more = phrases.length - SHOWN;
	const text = phrases.slice(0, SHOWN).join(', ') + (more > 0 ? `, and ${many(more, 'more change')}` : '');
	return { text, title: more > 0 ? phrases.join('\n') : '' };
}

/** An edit of the project, from what the server says changed: its title, its
 * description, or the two; null when it names neither. */
export function projectWords(detail) {
	const changed = detail.changed || [];
	const [title, description] = [changed.includes('title'), changed.includes('description')];
	if (!title && !description) return null;
	return { text: title && description ? AGENT_PROJECT.both : title ? AGENT_PROJECT.title : AGENT_PROJECT.description, title: '' };
}

function actionWords(entry) {
	const detail = entry.detail || {};
	if (entry.action === 'preview') return previewWords(detail);
	if (entry.action === 'project') return projectWords(detail);
	if (entry.action === 'run') return { text: `started run ${detail.number ?? ''}`.trim(), title: '' };
	if (entry.action === 'version') return { text: detail.name ? `saved the version “${detail.name}”` : 'saved a version', title: '' };
	if (entry.action === 'comparison') {
		const asks = detail.chosen ? 'asked you to compare' : 'asks you to compare';
		return { text: detail.question ? `${asks}: ${detail.question}` : `${asks} two results`, title: '' };
	}
	return null;
}

/** What a line opens, when the agent made a thing that the page shows: the run, the
 * changes of a version, the comparison. { show, id, number? }, or null. */
function linkOf(entry) {
	const detail = entry.detail || {};
	if (entry.action === 'run' && detail.run) return { show: 'run', id: detail.run, number: detail.number ?? null };
	if (entry.action === 'version' && detail.id) return { show: 'changes', id: detail.id };
	if (entry.action === 'comparison' && detail.id) return { show: 'comparison', id: detail.id };
	return null;
}

/** What a line is of, for the page to tell it from the line of the same thing that
 * the server keeps (`merge`): the run, the version, the comparison, the revision of a
 * write. Null for a preview and for an edit of the project: the server keeps none. */
function keyOf(action, detail = {}) {
	if (action === 'run' && detail.run) return `run:${detail.run}`;
	if (action === 'version' && detail.id) return `version:${detail.id}`;
	if (action === 'comparison' && detail.id) return `comparison:${detail.id}`;
	if (action === 'write' && detail.revision) return `write:${detail.revision}`;
	return null;
}

/**
 * The lines of one message of the server, in its order: [{ action, author, time,
 * text, title, link, key }]. `link`: what the line opens (`linkOf`), or null. `key`:
 * what the line is of (`keyOf`), or null. `entries` is its `activity`. `change` is what the page read of the
 * workflow for this message, { before, after, author, time }, or null when the page
 * read nothing new. The writes of one message are one line, at the place of the
 * first one: the page reads the workflow once, after the last of them. A write of a
 * person is no line: the line says what an agent did.
 */
export function lines(entries, change = null) {
	const found = [];
	let write = change ? writeWords(change.before, change.after) : null;
	const line = (action, author, time, words, link = null, key = null) =>
		found.push({ action, author: authorName(author), time: time ?? null, ...words, link, key });
	// The writes of the message are one line, of the revision that the page read.
	const wrote = keyOf('write', { revision: change?.revision });
	for (const entry of entries) {
		if (entry.author?.kind !== 'agent') continue;
		if (entry.action === 'write') {
			if (write && entry.detail?.changed !== false) {
				line('write', entry.author, entry.time, write, null, wrote);
				write = null;
			}
			continue;
		}
		const words = actionWords(entry);
		if (words) line(entry.action, entry.author, entry.time, words, linkOf(entry), keyOf(entry.action, entry.detail));
	}
	// A write with no entry of its own: the page was away from the events, and read
	// the workflow again.
	if (write && change.author?.kind === 'agent') line('write', change.author, change.time, write, null, wrote);
	return found;
}

/**
 * What an agent does now, from what the server holds: a comparison of its own that
 * waits for the person, else a run that it started and that goes on. { kind:
 * 'waiting' | 'running', author, text, link }, or null. `runs`: the runs of the
 * dataset; `comparisons`: the ones that are open.
 */
export function nowOf(runs = [], comparisons = []) {
	const asking = comparisons.find((one) => one.state === 'open' && one.author?.kind === 'agent');
	if (asking) return { kind: 'waiting', author: authorName(asking.author), text: AGENT.waits, link: { show: 'comparison', id: asking.id } };
	const running = runs.find((one) => one.state === 'active' && one.author?.kind === 'agent');
	if (running) {
		const link = { show: 'run', id: running.run, number: running.number };
		return { kind: 'running', author: authorName(running.author), text: AGENT.goesOn(running.number), link };
	}
	return null;
}

/**
 * The lines of what the server keeps with an author, for a page that did not see
 * them (step A3): the runs, the saved versions, the comparisons, and the last write
 * of the workflow, those of an agent only, in the form of `lines`. `runs`: the run
 * summaries; `versions`: the list of the versions (the copy of a run is no version
 * that an agent saved); `comparisons`: all of them; `write`: the last write, {
 * revision, author, time }, or null. The server keeps no words of a write, and no
 * time of a comparison: such a line has the words of today, or no time.
 */
export function pastLines({ runs = [], versions = [], comparisons = [], write = null } = {}) {
	const entries = [
		...runs.map((one) => ({ author: one.author, action: 'run', time: one.started, detail: { run: one.run, number: one.number } })),
		...versions.map((one) => ({ author: one.author, action: 'version', time: one.time, detail: { id: one.id, name: one.name } })),
		...comparisons.map((one) => ({ author: one.author, action: 'comparison', time: null, detail: { id: one.id, question: one.question, chosen: one.state === 'chosen' } }))
	];
	const found = [];
	for (const entry of entries) {
		if (entry.author?.kind !== 'agent') continue;
		const words = actionWords(entry);
		const key = keyOf(entry.action, entry.detail);
		found.push({ action: entry.action, author: authorName(entry.author), time: entry.time ?? null, ...words, link: linkOf(entry), key });
	}
	if (write?.author?.kind === 'agent') {
		const key = keyOf('write', write);
		found.push({ action: 'write', author: authorName(write.author), time: write.time ?? null, text: 'changed the workflow', title: '', link: null, key });
	}
	return found;
}

const at = (line) => (line.time ? Date.parse(line.time) : NaN);

/**
 * The list of the button: what the server keeps (`pastLines`) and what the page saw
 * (`lines`, in the order in which it came), the newest first, at most `keep`. A line
 * of the server that the page saw too is there one time, as the page saw it: its
 * words say more. A line with no time (a comparison that the page did not see) is
 * after the others, the last opened first.
 */
export function merge(past = [], live = [], keep = 50) {
	const seen = new Set(live.map((one) => one.key).filter(Boolean));
	const all = [...past.filter((one) => !one.key || !seen.has(one.key)), ...live].map((line, order) => ({ line, order }));
	all.sort((a, b) => {
		const [x, y] = [at(a.line), at(b.line)];
		if (Number.isNaN(x) !== Number.isNaN(y)) return Number.isNaN(x) ? 1 : -1;
		if (!Number.isNaN(x) && x !== y) return y - x;
		return b.order - a.order;
	});
	return all.slice(0, keep).map((one) => one.line);
}
