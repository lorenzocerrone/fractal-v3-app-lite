// The cost of the next run, in one line, for the field of a parameter that changed:
// "Next run: 8 Segment nuclei, then 8 Measure and 4 Well table; Convert is kept".
// It is read from the preview of the draft, and the draft is saved at once, so it is
// the cost of the next run, not of one field. Pure, with tests for `node --test`.

import { PARAMS, STATES } from '../words.js';
import { planTotals } from '../run/runButton.js';

const list = (items) =>
	items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;

/**
 * The next run of the draft. `steps` are the steps of the draft (`id`, `name`),
 * `answer` the answer of the preview: its steps (`step`, `jobs`, `waiting`, `exist`,
 * `blocked`), and the reasons that refuse a run (`error`, `check`), as the Run button
 * reads them. The jobs that start now come first, then the ones that wait for them; a
 * step whose nodes exist and that starts no job is kept. Null with no preview.
 */
export function nextRun(steps, answer) {
	if (!answer) return null;
	const reasons = answer.error ? [answer.error] : answer.check || [];
	if (reasons.length) return { refused: reasons, now: [], then: [], kept: [], blocked: 0, deletes: 0, jobs: 0 };
	const counts = answer.preview?.steps;
	if (!counts) return null;
	const byId = new Map(counts.map((one) => [one.step, one]));
	const now = [];
	const then = [];
	const kept = [];
	let blocked = 0;
	for (const step of steps || []) {
		const one = byId.get(step.id);
		if (!one) continue;
		const name = step.name || step.id;
		const jobs = one.jobs || 0;
		const waiting = one.waiting || 0;
		blocked += one.blocked || 0;
		if (jobs) now.push({ id: step.id, name, count: jobs + waiting });
		else if (waiting) then.push({ id: step.id, name, count: waiting });
		else if (one.exist) kept.push({ id: step.id, name });
	}
	// The nodes that the run deletes and that no job creates again, as the Run button counts them.
	const deletes = planTotals(answer)?.deletes || 0;
	return { now, then, kept, blocked, deletes, jobs: [...now, ...then].reduce((total, one) => total + one.count, 0) };
}

/** The line of the next run. */
export function costLine(cost) {
	if (!cost) return '';
	if (cost.refused) {
		const count = cost.refused.length;
		return `${PARAMS.nextRun}: ${PARAMS.cannotRun} · ${count} ${count === 1 ? PARAMS.reason : PARAMS.reasons}`;
	}
	const counted = (one) => `${one.count} ${one.name}`;
	let text = cost.jobs ? list(cost.now.map(counted)) : PARAMS.nothingToRun;
	if (cost.then.length) text += `${cost.now.length ? ', then ' : ''}${list(cost.then.map(counted))}`;
	if (cost.kept.length) {
		const names = cost.kept.length > 3 ? `${cost.kept.length} steps` : list(cost.kept.map((one) => one.name));
		text += `; ${names} ${cost.kept.length === 1 ? 'is' : 'are'} ${PARAMS.kept}`;
	}
	if (cost.deletes) text += ` · ${PARAMS.deletes} ${cost.deletes}`;
	if (cost.blocked) text += ` · ${cost.blocked} ${STATES.blocked.word}`;
	return `${PARAMS.nextRun}: ${text}`;
}
