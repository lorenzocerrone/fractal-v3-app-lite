// The named versions of a workflow, and the comparisons that wait for a person, in
// words. A version is one that a person or an agent saved under a name, or the copy
// of the workflow that a run holds; the server lists them the newest first. Pure
// functions, with tests for `node --test`.
import { VERSIONS, ASKS, HISTORY, CHANGES, RUNS } from '../words.js';
import { diff, changeWords } from '../workflow/diff.js';
import { normal } from '../workflow/normal.js';
import { withOf } from '../stores/query.js';
import { compareAddress } from '../compare/comparison.js';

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

// The history and the changes in the centre (step 5 of the plan of the centre pane).

/** The side of the changes that is the workflow of now, in the key `with`. */
export const NOW = 'now';

/** The id of the version that is the copy of the workflow of a run. */
export const runVersion = (run) => `run-${run}`;

/** The change of the selection that shows the changes from `from` to `to`, ids of
 * versions or `NOW`, for `select`. */
export const showChanges = (from, to = NOW) => ({ show: 'changes', with: withOf(from, to) });

/** A saved version, not the copy of a run: `v1`, `v2`… */
export const isSaved = (version) => !version.id.startsWith('run-');

/** The time of a row of the history: "today 17:40", "yesterday 17:40", "10 Dec 18:02". */
export function dayTime(text, today = new Date()) {
	if (!text) return '';
	const time = new Date(text);
	const clock = time.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
	const yesterday = new Date(today);
	yesterday.setDate(today.getDate() - 1);
	if (time.toDateString() === today.toDateString()) return `${HISTORY.today} ${clock}`;
	if (time.toDateString() === yesterday.toDateString()) return `${HISTORY.yesterday} ${clock}`;
	return `${time.toLocaleDateString([], { day: 'numeric', month: 'short' })} ${clock}`;
}

/**
 * The rows of the history, the newest first: each run of `runs` (the summaries that
 * the page read) and each saved version of `list` (`GET /versions`, which holds the
 * copies of the runs too: they are the rows of the runs). `more`: the server holds
 * older runs than these, so a version older than the last of them waits for them
 * (the caller says it only where runs and versions show together).
 * A row: { kind: 'run' | 'version', key, version (the id of its workflow), time, of }.
 */
export function historyRows(runs = [], list = [], more = false) {
	const rows = [
		...runs.map((run) => ({ kind: 'run', key: run.run, version: runVersion(run.run), time: run.started, of: run })),
		...(list || []).filter(isSaved).map((one) => ({ kind: 'version', key: one.id, version: one.id, time: one.time, of: one }))
	];
	const at = (row) => new Date(row.time).getTime() || 0;
	const oldest = more && runs.length ? at(rows[runs.length - 1]) : -Infinity;
	return rows.filter((row) => row.kind === 'run' || at(row) >= oldest).sort((a, b) => at(b) - at(a));
}

/** The words of a count of changes against now: "same", "1 change", "4 changes". */
export const againstWords = (count) => (count ? HISTORY.changes(count) : HISTORY.same);

/**
 * A side of the changes, by its id in `with`: { id, label, time, known }. `now` is
 * the workflow of now; `run-<id>` the copy of a run, by its number; any other id a
 * saved version, by its name. `runs`: the summaries of the runs that the page read;
 * `list`: the versions. `known`: the page found it.
 */
export function sideOf(id, runs = [], list = []) {
	if (id === NOW) return { id, label: CHANGES.now, time: null, known: true, now: true };
	const version = (list || []).find((one) => one.id === id);
	if (id.startsWith('run-')) {
		const run = runs.find((one) => runVersion(one.run) === id);
		const number = run?.number ?? Number(version?.name?.match(/\d+$/)?.[0] ?? NaN);
		const label = Number.isFinite(number) ? RUNS.run(number) : (version?.name ?? id);
		return { id, label, time: run?.started ?? version?.time ?? null, known: Boolean(run || version), now: false };
	}
	return { id, label: version?.name ?? id, time: version?.time ?? null, known: Boolean(version), now: false };
}

/** Where a step is in a workflow, in a few words: "after Convert", or "first". */
export function placeOf(workflow, id) {
	const found = normal(workflow);
	const at = found.steps.findIndex((one) => one.id === id);
	if (at < 0) return '';
	const before = at > 0 ? found.steps[at - 1] : found.scans.at(-1);
	return before ? CHANGES.after(before.name ?? before.id) : CHANGES.first;
}

/**
 * The rows of the table of the changes, from `diff(before, after)`: one row for a step
 * that was added or removed (where it is, or was), and one for each part of a change.
 * A row: { change, kind, id, name, key, what, before, after, value, first }. `key`:
 * what changed, for a test (the kind for a whole step, else the part); `what`, in
 * words. `value`: the part is a value of a parameter, in the type of code. `first`: the first row of its
 * change, which says the change and the name.
 */
export function changeRows(changes, before, after) {
	const rows = [];
	for (const one of changes) {
		const base = { change: one.change, kind: one.kind, id: one.id, name: one.name, first: true, value: false };
		if (one.change === 'added') {
			const where = one.kind === 'step' ? placeOf(after, one.id) : '';
			rows.push({ ...base, key: one.kind, what: CHANGES.kinds[one.kind] ?? one.kind, before: CHANGES.none, after: where || CHANGES.marks.added });
		} else if (one.change === 'removed') {
			const where = one.kind === 'step' ? placeOf(before, one.id) : '';
			rows.push({ ...base, key: one.kind, what: CHANGES.kinds[one.kind] ?? one.kind, before: where || CHANGES.marks.removed, after: CHANGES.none });
		} else {
			one.parts.forEach((part, at) => {
				const parameter = part.what.startsWith('parameter ');
				rows.push({
					...base,
					first: at === 0,
					key: parameter ? part.what.slice('parameter '.length) : part.what,
					what: parameter ? part.what.slice('parameter '.length) : part.what,
					value: parameter,
					before: part.before,
					after: part.after
				});
			});
		}
	}
	return rows;
}

/**
 * The marks of the graph of the changes, by the id of a scan or a step of the second
 * side: { mark: 'changed', count } (the parts that changed) or { mark: 'added' }. A
 * step with no mark is the same.
 */
export function marksOf(changes) {
	const marks = {};
	for (const one of changes) {
		if (one.kind !== 'step' && one.kind !== 'scan') continue;
		if (one.change === 'added') marks[one.id] = { mark: 'added', count: null };
		else if (one.change === 'changed') marks[one.id] = { mark: 'changed', count: one.parts.length };
	}
	return marks;
}

/** The scans and the steps of the first side that the second one does not hold. */
export const removedOf = (changes) =>
	changes.filter((one) => one.change === 'removed' && (one.kind === 'step' || one.kind === 'scan'));

/** The changes between two sides, from the first to the second, or null while a
 * workflow is not read. */
export const changesOf = (before, after) => (before && after ? diff(before, after) : null);
