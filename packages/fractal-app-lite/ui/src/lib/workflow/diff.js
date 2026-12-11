// What changed from one workflow to another, for a person: one entry for each scan,
// step, filter and source that was added, removed or changed, with the parts that
// changed. Pure functions, with tests for `node --test`.
import { normal, same } from './normal.js';

const text = (value) => (value === undefined ? '' : typeof value === 'string' ? value : JSON.stringify(value));
const NOT_GIVEN = 'not given'; // a parameter that a workflow does not hold
const taskText = (task) => (task ? `${task.package} ${task.name} ${task.version}` : '');

/** One entry of `from`, in a few words. */
const entryText = (entry) =>
	entry.source ? `source ${entry.source}` : `${entry.step ?? entry.scan} · ${entry.output}`;

const holderText = (one) =>
	[(one.from || []).map(entryText).join(', ') || 'nothing', one.where ? `where ${text(one.where)}` : '']
		.filter(Boolean)
		.join(' ');

/** A selection, in a few words; with no selection, the default of the task. */
export function selectionText(one) {
	if (!one) return 'the default';
	if (!one.related) return holderText(one);
	const relations = one.related.map((relation) => `${relation.type.replaceAll('_', ' ')} ${holderText(relation)}`);
	return [...relations, one.anchor ? `from ${one.anchor}` : ''].filter(Boolean).join('; ');
}

function parameterParts(before, after) {
	const parts = [];
	for (const name of new Set([...Object.keys(before), ...Object.keys(after)])) {
		if (same(before[name], after[name])) continue;
		parts.push({
			what: `parameter ${name}`,
			before: name in before ? text(before[name]) : NOT_GIVEN,
			after: name in after ? text(after[name]) : NOT_GIVEN
		});
	}
	return parts;
}

function scanParts(before, after) {
	const parts = [];
	if (!same(before.task, after.task)) parts.push({ what: 'task', before: taskText(before.task), after: taskText(after.task) });
	return [...parts, ...parameterParts(before.parameters, after.parameters)];
}

function stepParts(before, after) {
	const parts = [];
	if ((before.name ?? '') !== (after.name ?? '')) parts.push({ what: 'name', before: before.name ?? '', after: after.name ?? '' });
	if (!same(before.task, after.task)) parts.push({ what: 'task', before: taskText(before.task), after: taskText(after.task) });
	parts.push(...parameterParts(before.parameters, after.parameters));
	if (!same(before.primary, after.primary)) {
		parts.push({ what: 'primary input', before: selectionText(before.primary), after: selectionText(after.primary) });
	}
	const one = before.secondary || {};
	const two = after.secondary || {};
	for (const name of new Set([...Object.keys(one), ...Object.keys(two)])) {
		if (same(one[name], two[name])) continue;
		parts.push({ what: `input ${name}`, before: selectionText(one[name]), after: selectionText(two[name]) });
	}
	if (Boolean(before.temporary) !== Boolean(after.temporary)) {
		parts.push({ what: 'temporary', before: before.temporary ? 'yes' : 'no', after: after.temporary ? 'yes' : 'no' });
	}
	return parts;
}

function listChanges(kind, before, after, partsOf) {
	const changes = [];
	const old = new Map(before.map((one, at) => [one.id, { one, at }]));
	const now = new Map(after.map((one, at) => [one.id, { one, at }]));
	// The order of the ones that both hold: a step that was added moves no other step.
	const orderBefore = before.filter((one) => now.has(one.id)).map((one) => one.id);
	const orderAfter = after.filter((one) => old.has(one.id)).map((one) => one.id);
	for (const [id, { one, at }] of old) {
		if (!now.has(id)) changes.push({ kind, id, name: one.name ?? id, change: 'removed', parts: [] });
		else {
			const other = now.get(id);
			const parts = partsOf(one, other.one);
			if (orderBefore.indexOf(id) !== orderAfter.indexOf(id)) {
				parts.push({ what: 'position', before: String(at + 1), after: String(other.at + 1) });
			}
			if (parts.length) changes.push({ kind, id, name: other.one.name ?? id, change: 'changed', parts });
		}
	}
	for (const [id, { one }] of now) {
		if (!old.has(id)) changes.push({ kind, id, name: one.name ?? id, change: 'added', parts: [] });
	}
	return changes;
}

function mapChanges(kind, before = {}, after = {}) {
	const changes = [];
	for (const id of new Set([...Object.keys(before), ...Object.keys(after)])) {
		if (!(id in after)) changes.push({ kind, id, name: id, change: 'removed', parts: [] });
		else if (!(id in before)) changes.push({ kind, id, name: id, change: 'added', parts: [] });
		else if (!same(before[id], after[id])) {
			changes.push({
				kind,
				id,
				name: id,
				change: 'changed',
				parts: [{ what: 'its content', before: text(before[id]), after: text(after[id]) }]
			});
		}
	}
	return changes;
}

/**
 * The changes from `before` to `after`: [{ kind, id, name, change, parts }]. `kind`:
 * 'scan', 'step', 'filter' or 'source'. `change`: 'added', 'removed' or 'changed'.
 * `parts`, for a change: [{ what, before, after }], as texts. No entry: the two
 * workflows say the same.
 */
export function diff(before, after) {
	const one = normal(before);
	const two = normal(after);
	return [
		...listChanges('scan', one.scans, two.scans, scanParts),
		...listChanges('step', one.steps, two.steps, stepParts),
		...mapChanges('filter', one.filters, two.filters),
		...mapChanges('source', one.sources, two.sources)
	];
}

const KINDS = { scan: 'scan', step: 'step', filter: 'filter', source: 'source' };
const list = (names) => (names.length < 3 ? names.join(' and ') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);

/** One change of a step or of a scan as a few words: a parameter with its new
 * value, anything else by what it is. */
function changedWords(one) {
	const kind = KINDS[one.kind] ?? one.kind;
	// A filter and a source have one part, their content: the name says enough.
	if (one.kind === 'filter' || one.kind === 'source') return `changed the ${kind} ${one.name}`;
	if (one.parts.length === 1 && one.parts[0].what.startsWith('parameter ')) {
		const [part] = one.parts;
		const name = part.what.slice('parameter '.length);
		// A parameter that the workflow no longer gives has no value to say.
		if (part.after === NOT_GIVEN) return `removed ${name} of the ${kind} ${one.name}`;
		return `set ${name} of the ${kind} ${one.name} to ${part.after}`;
	}
	const renamed = one.parts.find((part) => part.what === 'name');
	if (one.parts.length === 1 && renamed) return `renamed the ${kind} ${renamed.before || one.id} to ${renamed.after || one.id}`;
	return `changed ${list(one.parts.map((part) => `the ${part.what}`))} of the ${kind} ${one.name}`;
}

/**
 * The changes of `diff` as short phrases with no subject, for a sentence that names
 * who made them: "added the step Segment nuclei", "removed the steps A and B", "set
 * threshold of the step Segment to 0.7". What was added comes first, then what was
 * removed, then each change.
 */
export function changeWords(changes) {
	const phrases = [];
	for (const [change, verb] of [
		['added', 'added'],
		['removed', 'removed']
	]) {
		for (const kind of Object.keys(KINDS)) {
			const names = changes.filter((one) => one.change === change && one.kind === kind).map((one) => one.name);
			if (names.length) phrases.push(`${verb} the ${KINDS[kind]}${names.length > 1 ? 's' : ''} ${list(names)}`);
		}
	}
	for (const one of changes) if (one.change === 'changed') phrases.push(changedWords(one));
	return phrases;
}
