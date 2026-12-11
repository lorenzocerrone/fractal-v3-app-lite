// The bindings of a step in words: what a node argument takes, what its default
// rule gives, what a relation finds for each job, and one real pair of nodes. Pure,
// with tests for `node --test`.

/** The noun of what an argument takes: its role when it has one ("unit"), else its
 * type ("image"). */
export const noun = (argument) => argument?.accepts?.role || argument?.accepts?.type || 'node';

/** A noun with its count: "1 image", "3 images". */
export const counted = (count, word) => `${count} ${count === 1 ? word : plural(word)}`;

export const plural = (word) => (/(s|x|ch|sh)$/.test(word) ? `${word}es` : `${word}s`);

/**
 * What the default rule of a secondary argument gives, in words: "Auto: the well
 * that holds it". "it" is the node of the primary argument; the rule can name another
 * argument, and then the words name it. `primary`: the name of the primary argument.
 * Null when the argument has no default.
 */
export function autoText(argument, primary) {
	const rule = argument?.default;
	if (!rule) return null;
	const of = (name) => (name === primary ? 'it' : name);
	if (rule.same_as) return `Auto: the same node as ${of(rule.same_as)}`;
	if (rule.parent_of) return `Auto: the ${noun(argument)} that holds ${of(rule.parent_of)}`;
	if (rule.ancestor_of) return `Auto: the nearest ${rule.role || noun(argument)} that holds ${of(rule.ancestor_of)}`;
	return 'Auto';
}

/** The words of an argument with no default, before the user binds it. */
export const noDefaultText = (argument) => (argument?.optional ? 'No node unless you add one' : 'Bind a node');

/**
 * What one relation (or the default, or `from`) gives for the jobs of a step, from
 * the counts of the engine `{ none, one, many }`: a level (`ok`, `warn`, `refuse` or
 * `quiet`), a short text, and a title. `type`: the noun of the argument; `per`: the
 * noun of the primary argument; `many` and `optional`: of the argument.
 */
export function countWords(counts, { type, per, many = false, optional = false }) {
	if (!counts) return null;
	const { none = 0, one = 0, many: several = 0 } = counts;
	const jobs = none + one + several;
	if (jobs === 0) return { level: 'quiet', text: `No ${per} to run on`, title: `No ${per} is selected: the step has no job.` };
	if (several && !many) {
		return {
			level: 'refuse',
			text: `⚠ ${counted(several, per)} ${several === 1 ? 'has' : 'have'} more than one ${type}`,
			title: `The argument takes one ${type}: these jobs are refused.`
		};
	}
	if (none && !optional) {
		return {
			level: 'warn',
			text: `⚠ ${counted(none, per)} ${none === 1 ? 'has' : 'have'} no ${type}`,
			title: `The jobs of these ${plural(per)} are blocked.`
		};
	}
	const parts = [];
	if (one) parts.push(several || none ? `1 ${type} for ${counted(one, per)}` : `1 ${type} each`);
	if (several) parts.push(`several for ${counted(several, per)}`);
	if (none) parts.push(`none for ${counted(none, per)}`);
	return { level: 'ok', text: `✓ ${parts.join(', ')}`, title: `What each of the ${counted(jobs, per)} gets.` };
}

/** A path, as short as it can be beside the path of `base`: the part below it. */
export function shortPath(path, base) {
	if (base && path.startsWith(`${base}/`)) return path.slice(base.length + 1);
	return path;
}

/** The words of a node of a reference: its path, and its id when it has one. */
export const refText = (ref, base = null) => `${shortPath(ref.path, base)}${ref.id ? ` · ${ref.id}` : ''}`;

/**
 * One real pair of nodes of a step: the inputs of a job of the step that ran, as
 * the record of a node that the job made says them. What keeps the pair true is
 * `owner`: the engine names the step as the owner of a node only while the job
 * that made it is a job of the workflow as it is now, so a change of its inputs or
 * of its parameters drops the owner, and the pair with it. The check against
 * `selected` is a second guard, weaker: it tests each node against what the
 * argument selects over all jobs, not against the pair of one job. Null when no
 * job of the workflow as it is now ran.
 *
 * `nodes`: the records of the dataset (with `owner` and `provenance`). `selected`:
 * the nodes that the preview selects for each argument of the step, as pairs
 * `[path, id]`. `primary`: the name of the primary argument. The answer is
 * `{ primary: ref, secondary: [{ name, refs }] }`.
 */
export function examplePair(nodes, step, selected, primary) {
	if (!selected) return null;
	const sets = Object.fromEntries(
		Object.entries(selected).map(([name, refs]) => [name, new Set(refs.map(([path, id]) => key({ path, id })))])
	);
	const has = (name, ref) => sets[name]?.has(key(ref)) ?? false;
	const seen = new Set();
	for (const node of nodes) {
		const made = node.provenance;
		if (node.owner !== step || !made?.primary || seen.has(made.primary.node)) continue;
		seen.add(made.primary.node);
		if (!has(primary, made.primary)) continue;
		const secondary = Object.entries(made.secondary || {}).map(([name, found]) => ({
			name,
			// An optional argument that got no node is null in the provenance.
			refs: (found == null ? [] : Array.isArray(found) ? found : [found])
				.filter(Boolean)
				.map(({ path, id }) => ({ path, id: id ?? null }))
		}));
		if (secondary.every(({ name, refs }) => refs.every((ref) => has(name, ref)))) {
			return { primary: { path: made.primary.path, id: made.primary.id ?? null }, secondary };
		}
	}
	return null;
}

const key = (ref) => `${ref.path}|${ref.id ?? ''}`;

/**
 * The first node that the preview selects for the primary argument: an example of
 * what one job runs on, when no job of the step ran yet.
 */
export function firstCandidate(selected, primary) {
	const first = selected?.[primary]?.[0];
	return first ? { path: first[0], id: first[1] ?? null } : null;
}

/**
 * The words of an entry of `from`: the name of a step or of a scan, and its output.
 * `steps`: the steps of the draft, so a step says its name and not its id.
 */
export function entryText(entry, steps = []) {
	if (entry.dataset) return 'the dataset';
	if (entry.source) return `source ${entry.source}`;
	const step = entry.step !== undefined ? steps.find((one) => one.id === entry.step) : null;
	const name = step ? step.name || step.id : (entry.scan ?? entry.step);
	return entry.output ? `${name} · ${entry.output}` : `${name} · any output`;
}
