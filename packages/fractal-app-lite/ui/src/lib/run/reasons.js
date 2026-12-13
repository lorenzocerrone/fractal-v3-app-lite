// The reasons of the next run, in words: why a step has jobs (the column "Why" of the
// plan, boards F and T1), and the parameters of a node then and now (boards H and
// T5). The server gives them with the preview (`step_reasons`, `reasons`,
// `reasons_of`): it compares each job of the next run with the job that made its
// nodes. The page cannot: a record holds the parameters with the defaults of the
// task, and the workflow holds them as written. Pure, with tests for `node --test`.
import { nodeKey } from '../stores/query.js';
import { REASONS, STATES } from '../words.js';

const LONG = 24; // the most letters of a value in a cell; the title has it whole

/** A value of a parameter, short: a text as it is, anything else as JSON. */
export function valueText(value, { whole = false } = {}) {
	if (value === undefined) return REASONS.none;
	const text = typeof value === 'string' ? value : JSON.stringify(value);
	return whole || text.length <= LONG ? text : `${text.slice(0, LONG - 1)}…`;
}

/** The two values of a change, short, or `whole`: "0.5 → 0.3"; a side with no value
 * is "–". */
const values = (one, whole = false) => REASONS.values(valueText(one.before, { whole }), valueText(one.now, { whole }));

/**
 * The parts of the reason of one step, in the order that they show: a change of the
 * version of the task, each parameter that changed, the steps after which an input is
 * made again, an input that is another node, then the jobs that are new, that run
 * again for their data, and the ones that differ by the hash alone. `step`: an entry
 * of `step_reasons`. `nameOf`: the name of a step by its id.
 *
 * Each part: `kind` (`task`, `parameter`, `input`, `new`, `again`, `hash`), `name`
 * (of the parameter or the input, when it has one), `text`, `values` (the two values,
 * or null), `jobs`, `partial` (some jobs of the step only), and `title`, the whole of
 * it for a tooltip.
 */
export function whyParts(step, nameOf = (id) => id) {
	if (!step) return [];
	const total = (step.new || 0) + (step.changed || 0) + (step.again || 0);
	const parts = [];
	const add = (part) =>
		parts.push({ name: null, values: null, whole: part.values ?? null, ...part, partial: part.jobs < total });

	const task = step.task || [];
	if (task.length) {
		const jobs = task.reduce((sum, one) => sum + one.jobs, 0);
		const one = task.length === 1 ? task[0] : null;
		add({
			kind: 'task',
			text: REASONS.changed(REASONS.task),
			values: one ? values(one) : null,
			whole: one ? values(one, true) : null,
			jobs,
			title: [REASONS.changed(REASONS.task), ...task.map((each) => values(each, true))].join(' · ')
		});
	}
	// A parameter that changed in more than one way (two values before): its name only.
	const byName = new Map();
	for (const one of step.parameters || []) {
		if (!byName.has(one.name)) byName.set(one.name, []);
		byName.get(one.name).push(one);
	}
	for (const [name, groups] of byName) {
		add({
			kind: 'parameter',
			name,
			text: REASONS.changed(name),
			values: groups.length === 1 ? values(groups[0]) : null,
			whole: groups.length === 1 ? values(groups[0], true) : null,
			jobs: groups.reduce((sum, one) => sum + one.jobs, 0),
			title: [REASONS.changed(name), ...groups.map((one) => values(one, true))].join(' · ')
		});
	}
	// The inputs that are made again, by the steps that make them: one part for the
	// same steps, whatever the input; an input that is another node that exists.
	const byAfter = new Map();
	for (const one of step.inputs || []) {
		const after = one.after || [];
		if (!after.length) {
			add({ kind: 'input', name: one.name, text: REASONS.changed(one.name), jobs: one.jobs, title: REASONS.other(one.name) });
			continue;
		}
		const key = JSON.stringify(after);
		const found = byAfter.get(key);
		if (found) {
			found.names.push(one.name);
			found.jobs = Math.min(total, found.jobs + one.jobs);
			found.partial = found.jobs < total;
			found.title = REASONS.afterTitle(found.names.join(', '));
		} else {
			const part = { kind: 'input', name: one.name, text: REASONS.after(after.map(nameOf)), jobs: one.jobs };
			add({ ...part, title: REASONS.afterTitle(one.name) });
			byAfter.set(key, Object.assign(parts.at(-1), { names: [one.name] }));
		}
	}
	for (const part of byAfter.values()) delete part.names;
	if (step.new) add({ kind: 'new', text: STATES.new.word, jobs: step.new, title: REASONS.newTitle });
	if (step.again) add({ kind: 'again', text: REASONS.again, jobs: step.again, title: REASONS.againTitle });
	// Changed jobs with nothing to say: they differ by the scheme of the hash only. The
	// groups say how many jobs each has, not which: the jobs past their sum have no
	// group for sure (all of them when there is no group), unless the server left
	// groups out.
	const named = [...task, ...(step.parameters || []), ...(step.inputs || [])].reduce((sum, one) => sum + one.jobs, 0);
	const bare = step.more ? 0 : (step.changed || 0) - named;
	if (bare > 0) add({ kind: 'hash', text: REASONS.hash, jobs: bare, title: REASONS.hashTitle });
	return parts;
}

/** One part in words: "threshold changed · 0.5 → 0.3", with its jobs when the part is
 * of some jobs of the step only. */
export const partText = (part) =>
	[part.text, part.values, part.partial ? REASONS.jobs(part.jobs) : null].filter(Boolean).join(' · ');

/** One part in words, whole: its values are not cut. */
export const wholeText = (part) =>
	[part.text, part.whole, part.partial ? REASONS.jobs(part.jobs) : null].filter(Boolean).join(' · ');

/**
 * The "Why" of a step in the plan: `parts`, all of them; `shown`, the first ones;
 * `more`, the count of the others with the groups that the server left out; `words`,
 * all of it in words, whole, for a reader of the screen; and `title`, the same with
 * what each part means, for a tooltip.
 */
export function why(step, nameOf, shown = 2) {
	const parts = whyParts(step, nameOf);
	const left = step?.more || 0;
	return {
		parts,
		shown: parts.slice(0, shown),
		more: Math.max(0, parts.length - shown) + left,
		words: [...parts.map(wholeText), left ? REASONS.left(left) : null].filter(Boolean).join(', '),
		title: parts.map((part) => [part.title, part.partial ? REASONS.jobs(part.jobs) : null].filter(Boolean).join(' · ')).join('\n')
	};
}

/** The reason whose job of before made a node, in a list of reasons, or null. */
export function reasonOf(reasons, node) {
	const key = nodeKey(node);
	return (reasons || []).find((one) => (one.nodes || []).some((made) => nodeKey(made) === key)) ?? null;
}

/**
 * The parameters of a node then and now. `given`: the parameters of its provenance
 * (with the defaults filled in). `reason`: the reason of the job of the next run that
 * replaces it, or null. `current`: the node is what the workflow requires now, so
 * that its parameters now are the ones that it was made with.
 *
 * The answer: `now`, whether the page knows the values of now (a reason, or a node
 * that is current); `rows`, one for each name of `given` then each name that only
 * the workflow of now has: `name`, `before`, `after` (undefined: no value on that
 * side), `changed`; and `task`, the version before and now when it changed, or null.
 */
export function thenAndNow(given, reason, current) {
	const before = given && typeof given === 'object' && !Array.isArray(given) ? given : {};
	const now = Boolean(reason) || Boolean(current);
	const changes = new Map((reason?.parameters || []).map((one) => [one.name, one]));
	const rows = Object.entries(before).map(([name, value]) => {
		const change = changes.get(name);
		return { name, before: value, after: !now ? undefined : change ? change.now : value, changed: Boolean(change) };
	});
	for (const [name, change] of changes) {
		if (!(name in before)) rows.push({ name, before: undefined, after: change.now, changed: true });
	}
	return { now, rows, task: reason?.task ?? null };
}
