// What an edge of the graph of a workflow says: the links that it stands for (see
// `inputLinks`), how it is drawn, what is wrong with it, and its words. Pure
// functions, with tests for `node --test`.
import { inputLinks } from './refs.js';

/** A link that only narrows a selection: through a condition or a filter. A
 * source in `from` is a part of the selection itself. */
export const narrows = (link) => Boolean(link.via) && link.via.source === undefined;

// The selection that a link is a part of, in its step.
const selectionOf = (link) => (link.primary ? 'primary' : `${link.argument}\n${link.relation}`);

/** One edge for each scan or step that a step reads from, with its links. Each
 * link of a selection has `shared`: how many scans and steps that selection reads,
 * because its counts are for them all. */
export function graphEdges(workflow) {
	const edges = new Map();
	for (const step of workflow.steps || []) {
		const links = inputLinks(workflow, step.id);
		const readers = new Map();
		for (const link of links.filter((one) => !narrows(one))) {
			if (!readers.has(selectionOf(link))) readers.set(selectionOf(link), new Set());
			readers.get(selectionOf(link)).add(link.from);
		}
		for (const link of links) {
			const key = `${link.from}\n${step.id}`;
			if (!edges.has(key)) edges.set(key, { from: link.from, to: step.id, links: [] });
			const shared = narrows(link) ? 0 : readers.get(selectionOf(link)).size;
			edges.get(key).links.push({ ...link, shared });
		}
	}
	return [...edges.values()];
}

/** How an edge is drawn: 'primary' (solid) when a link feeds the selection of the
 * primary node argument, 'secondary' (dashed) when one feeds another, else
 * 'indirect' (dotted: only through conditions and filters). */
export function edgeKind(links) {
	if (links.some((link) => link.primary && !narrows(link))) return 'primary';
	if (links.some((link) => !link.primary && !narrows(link))) return 'secondary';
	return 'indirect';
}

/** The link that gives an edge its colour: the first of its kind. */
export const mainLink = (links) =>
	links.find((link) => link.primary && !narrows(link)) ?? links.find((link) => !narrows(link)) ?? links[0];

/**
 * What is wrong with a link, on the counts of the preview of its step: null, or
 * { level: 'refuse' | 'warn', short, text }. Only a link of a selection has
 * counts: a condition and a filter only narrow them. While the counts are not
 * final (a step before is not closed), what they find wrong is only a warning.
 * `argument`: the definition of the secondary node argument of the link.
 */
export function linkProblem(link, counts, argument) {
	if (!counts || narrows(link)) return null;
	const found = problemOf(link, counts, argument);
	if (!found || counts.final !== false || found.level !== 'refuse') return found;
	return { ...found, level: 'warn', text: `${found.text} (for now: the counts are not final)` };
}

function problemOf(link, counts, argument) {
	if (link.primary) {
		return counts.primary === 0 ? { level: 'refuse', short: '0', text: 'no candidate: the step makes no job' } : null;
	}
	const found = counts.secondary?.[link.argument]?.[link.relation];
	if (!found) return null;
	const { one = 0, many = 0, none = 0 } = found;
	if (many && argument && !argument.many) {
		return { level: 'refuse', short: 'n', text: `${many} candidates get many nodes: the argument takes one` };
	}
	if (none && !argument?.optional) {
		if (!one && !many) return { level: 'refuse', short: '0', text: 'no candidate gets a node: each job is blocked' };
		return { level: 'warn', short: '!', text: `${none} candidates get no node: their jobs are blocked` };
	}
	return null;
}

const LEVELS = { warn: 1, refuse: 2 };

/** The worst problem of the problems given, or null. */
export const worst = (problems) =>
	problems.filter(Boolean).reduce((one, two) => (!one || LEVELS[two.level] > LEVELS[one.level] ? two : one), null);

/** The words for a link: what it reads, what it feeds and how, and its counts. */
export function linkWords(link, { primaryName = 'primary', counts = null } = {}) {
	const read = link.output ? `${link.from}.${link.output}` : link.from;
	const feeds = link.primary
		? `${primaryName} (primary)`
		: `${link.argument}${link.type ? `, ${link.type.replaceAll('_', ' ')}` : ''}`;
	const via = !link.via
		? ''
		: link.via.filter !== undefined
			? ` · through the filter ${link.via.filter}`
			: link.via.source !== undefined
				? ` · through the source ${link.via.source}`
				: ' · in a condition';
	let count = '';
	if (counts && !narrows(link)) {
		if (link.primary) count = `${counts.primary} candidates`;
		else {
			const found = counts.secondary?.[link.argument]?.[link.relation];
			if (found) {
				count = [['1 → 1', found.one], ['1 → n', found.many], ['1 → 0', found.none]]
					.filter(([, n]) => n)
					.map(([words, n]) => `${words} ×${n}`)
					.join(', ') || 'no candidate';
			}
		}
		if (count && link.shared > 1) {
			count += ` · for all ${link.shared} inputs of this ${link.type ? 'relation' : 'argument'}`;
		}
	}
	return { read, feeds: feeds + via, count };
}

/** The ids of the nodes upstream ('up'), downstream ('down') or both of `id`,
 * with `id`. */
export function lineage(edges, id, way = 'both') {
	const found = new Set([id]);
	const walk = (start, next) => {
		const todo = [start];
		while (todo.length) {
			const at = todo.pop();
			for (const edge of edges) {
				const [here, there] = next(edge);
				if (here === at && !found.has(there)) {
					found.add(there);
					todo.push(there);
				}
			}
		}
	};
	if (way !== 'up') walk(id, (edge) => [edge.from, edge.to]);
	if (way !== 'down') walk(id, (edge) => [edge.to, edge.from]);
	return found;
}
