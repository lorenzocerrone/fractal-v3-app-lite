// The lens of the dataset pane: which nodes of the tree are marked, and why. The
// tree always holds every node; a lens answers one question about them. Pure
// functions on the answer of the preview and on the node records, with tests for
// `node --test`.
import { fates } from '../run/runButton.js';
import { nodeKey } from '../stores/query.js';
import { STATES } from '../words.js';

/** The lenses, in the order of the menu: key and words. */
export const LENSES = [
	['next', 'what the next run changes'],
	['in', 'the inputs of the step'],
	['out', 'the outputs of the step'],
	['run', 'the nodes of the run'],
	['all', 'no mark']
];

const many = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

// What the next run does to a node that exists, by the group of the preview: the
// group, the state that it says (`lib/words.js`) and the words of the record.
const FATES = [
	['deleted', 'deleted', 'The workflow no longer requires this node: the next run deletes it, and no job creates it again.'],
	['not_seen', 'deleted', 'The last probe did not return the node that it comes from: the next run deletes it.'],
	['overwrite', 'rerun', 'The next run deletes this node and creates it again.'],
	['maybe_overwrite', 'maybe', 'The next run can delete this node: the answer waits for a step that is not closed.']
];

/** A node that does not exist yet, in the shape of a node record. */
export const ghostOf = (one) => ({
	path: one.path,
	id: one.id ?? null,
	type: one.type,
	name: one.name,
	parent: one.parent,
	fractal: { role: one.role },
	output: one.output,
	owner: one.step,
	ready: one.ready,
	ghost: true
});

/**
 * The marks of a lens. `lens`: { kind, argument }. `context`: the answer of the
 * preview, the node records, the step in the editor (`scan`: it is a scan) and the
 * run on the page.
 *
 * The answer: `marks`, a map from the key of a node to { tone, text, title, state }.
 * `state` is the key of a state in `lib/words.js`, for a mark that says a state: every
 * mark of the next run, and the nodes to come in the lens of the outputs. The other
 * marks say a name (an argument, an output, a run) and have no `state`. `counts`, for
 * the next run only: the marked nodes by state, with `new` for every node to come
 * (the ones that wait for a job too);
 * `ghosts`, the nodes that do not exist yet and that the lens shows; `words`, one
 * line for the whole; and `notes`, more lines.
 */
export function lensOf(lens, { answer = null, nodes = [], step = null, scan = false, run = null } = {}) {
	const marks = new Map();
	const ghosts = [];
	const notes = [];
	const have = new Set(nodes.map(nodeKey));
	const fresh = (answer?.new || []).filter((one) => !have.has(nodeKey(one)));

	if (lens.kind === 'next') {
		const groups = fates(answer);
		const counts = {};
		for (const [group, state, title] of FATES) {
			for (const ref of groups?.[group] || []) {
				marks.set(nodeKey(ref), { tone: STATES[state].tone, text: STATES[state].word, title, state });
				counts[state] = (counts[state] || 0) + 1;
			}
		}
		for (const ref of answer?.cleared || []) {
			marks.set(nodeKey(ref), {
				tone: STATES.cleared.tone,
				text: STATES.cleared.label.toLowerCase(),
				title: STATES.cleared.title,
				state: 'cleared'
			});
		}
		for (const one of fresh) {
			ghosts.push(ghostOf(one));
			marks.set(nodeKey(one), {
				tone: STATES.new.tone,
				text: one.ready ? STATES.new.word : `${STATES.new.word} · ${STATES.queued.word}`,
				state: one.ready ? 'new' : 'queued',
				title: one.ready
					? `The step ${one.step} creates this node in the next run.`
					: `The step ${one.step} creates this node in the next run, after the job that it waits for.`
			});
		}
		for (const one of answer?.unpredicted || []) {
			notes.push(
				`${one.step} · ${one.output}: the task says which ${one.type} nodes it creates when it runs (${many(one.jobs, 'job')}).`
			);
		}
		if (answer?.new_more) notes.push(`${answer.new_more} more new nodes are not in the tree.`);
		const cleared = (answer?.cleared || []).length;
		counts.new = fresh.length;
		counts.cleared = cleared;
		const parts = ['new', 'rerun', 'deleted', 'maybe', 'cleared']
			.filter((state) => counts[state])
			.map((state) => `${counts[state]} ${STATES[state].word}`);
		const words = !answer?.preview
			? ''
			: parts.length
				? `The next run: ${parts.join(' · ')}.`
				: 'The next run changes no node.';
		return { marks, ghosts, words, notes, counts };
	}

	if (lens.kind === 'in') {
		const selected = answer?.selected?.[step] || {};
		const shown = new Set();
		for (const [argument, refs] of Object.entries(selected)) {
			if (lens.argument && lens.argument !== argument) continue;
			for (const [path, id] of refs) {
				const key = nodeKey({ path, id });
				const before = marks.get(key);
				marks.set(key, {
					tone: 'accent',
					text: before ? `${before.text}, ${argument}` : argument,
					title: `The step ${step} takes this node as ${before ? `${before.text} and ${argument}` : argument}.`
				});
				shown.add(key);
			}
		}
		// An input can be a node that an earlier step creates in the same run.
		for (const one of fresh) if (shown.has(nodeKey(one))) ghosts.push(ghostOf(one));
		const what = lens.argument ? `${lens.argument} of ${step}` : `inputs of ${step}`;
		const words = !step
			? 'No step is in the editor.'
			: scan
				? `${step} is a scan: it takes no node, it reads its source.`
				: `${many(marks.size, 'node')}: the ${what}.`;
		return { marks, ghosts, words, notes };
	}

	if (lens.kind === 'out') {
		for (const node of nodes) {
			if (node.owner !== step || !step) continue;
			marks.set(nodeKey(node), {
				tone: 'ok',
				text: node.output || 'output',
				title: `The step ${step} created this node${node.output ? `, as its output ${node.output}` : ''}.`
			});
		}
		const made = marks.size;
		for (const one of fresh) {
			if (one.step !== step || !step) continue;
			ghosts.push(ghostOf(one));
			marks.set(nodeKey(one), {
				tone: STATES.new.tone,
				text: one.ready ? STATES.new.word : `${STATES.new.word} · ${STATES.queued.word}`,
				state: one.ready ? 'new' : 'queued',
				title: `The step ${step} creates this node in the next run.`
			});
		}
		const words = !step
			? 'No step is in the editor.'
			: [`${many(made, 'node')} of ${step}`, ghosts.length ? `${ghosts.length} more after the next run` : '']
					.filter(Boolean)
					.join(' · ') + '.';
		return { marks, ghosts, words, notes };
	}

	if (lens.kind === 'run') {
		for (const node of nodes) {
			if (!run || node.job_mark?.run !== run.run) continue;
			marks.set(nodeKey(node), {
				tone: 'accent',
				text: `run ${run.number ?? ''}`.trim(),
				title: `A job of the run ${run.number ?? run.run} created this node.`
			});
		}
		const words = !run ? 'No run is selected.' : `${many(marks.size, 'node')} of the run ${run.number ?? ''}.`.replace(' .', '.');
		return { marks, ghosts, words, notes };
	}

	return { marks, ghosts, words: '', notes };
}
