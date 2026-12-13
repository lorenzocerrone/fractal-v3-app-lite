// What an agent changed in the steps of the workflow, from the workflow before its
// write and after it (step A2 of the plan of the centre pane): the mark of a step in
// the list, what its notice says, and the values of before that "Take it back" sends.
// Pure functions, with tests for `node --test`.
import { diff } from '../workflow/diff.js';
import { writeWords } from '../agent/words.js';

/** The workflow before a write, as a side of the changes (`with`): the page holds it
 * in memory, by the revision that the write made. */
const BEFORE = 'before-';
export const beforeSide = (revision) => `${BEFORE}${revision}`;
export const isBeforeSide = (id) => typeof id === 'string' && id.startsWith(BEFORE);

/**
 * The marks after one write of an agent: by the id of a step, { author, time, side,
 * last, added }. `side`: the workflow before the first write that the person has not
 * seen, so a second write keeps the side of the first. `last`: the side of this
 * write, whose workflow after it says what the agent wrote. A step that the write
 * removed loses its mark. `removed`: the steps and the scans that it removed, [{ id,
 * name }].
 */
export function markWrite(marks, { before, after, author, time, side }) {
	const next = { ...marks };
	const removed = [];
	for (const one of diff(before, after)) {
		if (one.change === 'removed' && (one.kind === 'step' || one.kind === 'scan')) {
			delete next[one.id];
			removed.push({ id: one.id, name: one.name });
			continue;
		}
		if (one.kind !== 'step') continue;
		const earlier = next[one.id];
		next[one.id] = { author, time, side: earlier?.side ?? side, last: side, added: earlier?.added ?? one.change === 'added' };
	}
	return { marks: next, removed };
}

const only = (workflow, id) => ({
	scans: (workflow?.scans || []).filter((one) => one.id === id),
	steps: (workflow?.steps || []).filter((one) => one.id === id)
});

/** What changed in one step (or scan), from the workflow before to the one of now,
 * as `writeWords` says it; null when it is as it was. */
export const stepWords = (before, now, id) => writeWords(only(before, id), only(now, id));

/**
 * The workflow of now with the values of before for one step: the step of before in
 * its place; a step that before did not hold goes. Null when now has no such step.
 */
export function takeBack(now, before, id) {
	const at = (now.steps || []).findIndex((one) => one.id === id);
	if (at < 0) return null;
	const old = (before?.steps || []).find((one) => one.id === id);
	const steps = [...now.steps];
	if (old) steps[at] = JSON.parse(JSON.stringify(old));
	else steps.splice(at, 1);
	return { ...now, steps };
}

/** The step or the scan that the step editor shows: the one of the selection when
 * the workflow holds it, else the first step, else the first scan. */
export function shownStep(workflow, step) {
	const ids = [...(workflow?.steps || []), ...(workflow?.scans || [])].map((one) => one.id);
	if (step && ids.includes(step)) return step;
	return workflow?.steps?.[0]?.id ?? workflow?.scans?.[0]?.id ?? null;
}

/** The newest run that made one of `nodes` (the nodes of one output of a step), or
 * null. `runs`: the runs of the page, the newest first. */
export function runOfOutput(nodes, runs) {
	const made = new Set(nodes.filter((one) => one.job_mark?.run).map((one) => one.job_mark.run));
	return runs.find((one) => made.has(one.run)) ?? null;
}
