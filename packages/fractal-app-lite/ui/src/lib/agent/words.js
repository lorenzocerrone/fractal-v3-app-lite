// What an agent did in a project, as sentences for a person: "Claude added the step
// Segment nuclei", "Claude previewed: 2 jobs, nothing blocked". The server tells
// each request of an agent (`activity` in a message of the events); the words of a
// write come from the diff of the workflow before and after it. Pure functions, with
// tests for `node --test`.
import { counted, AGENT } from '../words.js';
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

function actionWords(entry) {
	const detail = entry.detail || {};
	if (entry.action === 'preview') return previewWords(detail);
	if (entry.action === 'run') return { text: `started run ${detail.number ?? ''}`.trim(), title: '' };
	if (entry.action === 'version') return { text: detail.name ? `saved the version “${detail.name}”` : 'saved a version', title: '' };
	if (entry.action === 'comparison') {
		return { text: detail.question ? `asks you to compare: ${detail.question}` : 'asks you to compare two results', title: '' };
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

/**
 * The lines of one message of the server, in its order: [{ action, author, time,
 * text, title, link }]. `link`: what the line opens (`linkOf`), or null. `entries` is its `activity`. `change` is what the page read of the
 * workflow for this message, { before, after, author, time }, or null when the page
 * read nothing new. The writes of one message are one line, at the place of the
 * first one: the page reads the workflow once, after the last of them. A write of a
 * person is no line: the line says what an agent did.
 */
export function lines(entries, change = null) {
	const found = [];
	let write = change ? writeWords(change.before, change.after) : null;
	const line = (action, author, time, words, link = null) =>
		found.push({ action, author: authorName(author), time: time ?? null, ...words, link });
	for (const entry of entries) {
		if (entry.author?.kind !== 'agent') continue;
		if (entry.action === 'write') {
			if (write && entry.detail?.changed !== false) {
				line('write', entry.author, entry.time, write);
				write = null;
			}
			continue;
		}
		const words = actionWords(entry);
		if (words) line(entry.action, entry.author, entry.time, words, linkOf(entry));
	}
	// A write with no entry of its own: the page was away from the events, and read
	// the workflow again.
	if (write && change.author?.kind === 'agent') line('write', change.author, change.time, write);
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
