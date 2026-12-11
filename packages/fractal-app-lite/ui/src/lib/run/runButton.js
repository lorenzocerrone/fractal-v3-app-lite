// What the next run does, in numbers, and what the run button says and does. Pure
// functions on the answer of the preview and on the records of a run, with tests
// for `node --test`.

import { nodeKey } from '../stores/query.js';
import { STATES } from '../words.js';

/** The groups of nodes that a run removes or creates again: key, tone, words, what
 * it means, and the state that it says (`lib/words.js`). */
export const GROUPS = [
	['deleted', 'deleted', 'The workflow no longer requires these nodes.'],
	['not_seen', 'deleted', 'They come from a node that the last probe did not return.', 'not seen'],
	['overwrite', 'rerun', 'The run deletes these nodes and creates them again.'],
	['maybe_overwrite', 'maybe', 'The answer waits for a step that is not closed.']
].map(([group, state, about, words = STATES[state].word]) => [group, STATES[state].tone, words, about, state]);

/**
 * The nodes that the next run removes, by group, for a person. They are the groups
 * of the preview, with one change: a node that no job can create again (`gone` in
 * the answer: no step of the workflow has its task) is deleted, in whatever group
 * the preview has it. The preview gives a node the group of the node that it comes
 * from, so the node of a step that the user removed can be "created again" there.
 */
export function fates(answer) {
	const preview = answer?.preview;
	if (!preview) return null;
	const gone = new Set((answer.gone || []).map(nodeKey));
	const found = Object.fromEntries(GROUPS.map(([group]) => [group, []]));
	for (const [group] of GROUPS) {
		for (const ref of preview[group] || []) found[gone.has(nodeKey(ref)) ? 'deleted' : group].push(ref);
	}
	return found;
}

const sum = (steps, key) => (steps || []).reduce((total, step) => total + (step[key] || 0), 0);
const many = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

/** The totals of a preview answer, or null with no preview. */
export function planTotals(answer) {
	const preview = answer?.preview;
	if (!preview) return null;
	const totals = { clears: answer.clears || 0 };
	for (const key of ['jobs', 'waiting', 'exist', 'blocked', 'refused']) totals[key] = sum(preview.steps, key);
	const groups = fates(answer);
	for (const [group] of GROUPS) totals[group] = groups[group].length;
	// The jobs of a run: the ones that start now, and the ones that wait for them.
	totals.work = totals.jobs + totals.waiting;
	// The nodes that the run removes and that no job creates again.
	totals.deletes = totals.deleted + totals.not_seen;
	totals.nothing =
		totals.work === 0 && GROUPS.every(([group]) => totals[group] === 0) && totals.clears === 0;
	return totals;
}

/** One line for what the next run does. */
export function planLine(totals) {
	if (!totals) return '';
	if (totals.nothing) {
		const held = [
			totals.blocked ? `${totals.blocked} ${STATES.blocked.word}` : '',
			totals.refused ? `${totals.refused} ${STATES.refused.word}` : ''
		].filter(Boolean);
		return ['nothing to run', ...held].join(' · ');
	}
	return [
		totals.work ? many(totals.work, 'job') : '',
		totals.overwrite ? `${totals.overwrite} ${STATES.rerun.word}` : '',
		totals.deletes ? `deletes ${totals.deletes}` : '',
		totals.maybe_overwrite ? `${totals.maybe_overwrite} ${STATES.maybe.word}` : '',
		totals.clears ? `clears ${totals.clears}` : '',
		totals.blocked ? `${totals.blocked} ${STATES.blocked.word}` : '',
		totals.refused ? `${totals.refused} ${STATES.refused.word}` : ''
	]
		.filter(Boolean)
		.join(' · ');
}

/**
 * How far a run is: the jobs that ended, and the jobs that the run has for sure.
 * `jobs` are the job records of the run when the page holds them. The total is null
 * when the page holds none: then only the ended jobs are known.
 */
export function runProgress(run, jobs = null) {
	const counts = run?.counts || [];
	const ended = sum(counts, 'done') + sum(counts, 'failed');
	if (!jobs) return { ended, total: null };
	return { ended, total: Math.max(ended, jobs.length) + sum(counts, 'waiting') };
}

const SCAN = 'has not probed';

/** Whether the only reasons that a run cannot start are scans of the raw data that
 * have not read their source yet: the page offers the scan, not the reasons. */
export const onlyScan = (reasons) => reasons.length > 0 && reasons.every((reason) => reason.includes(SCAN));

/**
 * The run button: its words, whether it is enabled, and what a click does
 * (`run`, `confirm`: a run that deletes nodes asks first, `stop`, or null). `jobs`,
 * `deletes`, `blocked` and `reasons` are the numbers behind the words, on every path,
 * for a test and for a page that says them otherwise.
 */
export function runButton({
	answer = null,
	stale = false,
	busy = null,
	working = null,
	active = null,
	progress = null,
	stopping = false
} = {}) {
	const off = (kind, label, title = '', more = {}) => ({
		kind,
		label,
		title,
		tone: '',
		disabled: true,
		action: null,
		reasons: [],
		scan: false,
		jobs: 0,
		deletes: 0,
		blocked: 0,
		...more
	});
	if (active) {
		if (stopping) return off('stopping', 'Stopping…', `run ${active.number} stops`);
		const done = progress?.total ? `${progress.ended}/${progress.total}` : `${progress?.ended ?? 0} done`;
		return {
			...off('active', `Stop · ${done}`, `run ${active.number} is active: stop it`),
			tone: 'danger',
			disabled: false,
			action: 'stop'
		};
	}
	if (working === 'run') return off('starting', 'Starting…');
	if (busy) return off('busy', 'Run', `${busy} changes the dataset now`);
	if (working) return off('busy', 'Run', 'the page waits for a request');
	if (!answer || stale) return off('loading', 'Run…', 'the server reads the workflow');
	if (answer.error) return off('invalid', 'Cannot run', answer.error, { reasons: [answer.error] });
	const reasons = answer.check || [];
	if (reasons.length) {
		return off('refused', `Cannot run · ${many(reasons.length, 'reason')}`, reasons.join('\n'), {
			reasons,
			scan: onlyScan(reasons)
		});
	}
	const totals = planTotals(answer);
	if (!totals) return off('loading', 'Run…');
	if (totals.nothing) {
		const label = totals.blocked ? `Nothing to run · ${totals.blocked} blocked` : 'Nothing to run';
		return off('nothing', label, 'The dataset has what the workflow requires: a run changes nothing.', {
			blocked: totals.blocked
		});
	}
	const parts = [
		totals.work ? many(totals.work, 'job') : '',
		totals.deletes ? `deletes ${totals.deletes}` : '',
		!totals.work && !totals.deletes && totals.clears ? `clears ${totals.clears}` : ''
	].filter(Boolean);
	const title = totals.waiting
		? `${totals.jobs} start now, ${totals.waiting} wait for them`
		: planLine(totals);
	return {
		kind: 'ready',
		label: ['Run', ...parts].join(' · '),
		title,
		tone: 'primary',
		disabled: false,
		// `deleted`: the nodes that a run deletes, and that no job creates again.
		action: totals.deleted ? 'confirm' : 'run',
		reasons: [],
		scan: false,
		jobs: totals.work,
		deletes: totals.deletes,
		blocked: totals.blocked
	};
}
