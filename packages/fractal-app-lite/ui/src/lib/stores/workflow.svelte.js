// The workflow of the dataset on the page: the draft that the user edits, the JSON
// that the server holds, and the preview of the draft.
//
// The workflow of the server has a revision. The page sends each save with the
// revision that it read, so a save never goes over the write of another: an agent, or
// another window. When another wrote, the page takes the new workflow as one change
// that undo takes back; with an edit of its own that is not saved, it keeps both in
// `theirs` and saves nothing until the person chooses.
import { untrack } from 'svelte';
import { api, readWorkflow, writeWorkflow } from '../api.js';
import { same } from '../workflow/normal.js';
import { page, path, fail } from './page.svelte.js';
import { beforeSide, isBeforeSide, markWrite, takeBack, stepWords } from './agentChanges.js';
import { when } from '../versions/versions.js';
import { AGENT_CHANGED } from '../words.js';

export const flow = $state({
	draft: null, // the workflow as the user edits it
	saved: '', // the JSON of the workflow that the server holds
	revision: null, // the revision of `saved`; null: the server gave none
	// Another wrote the workflow while an edit of the page waits: { workflow,
	// revision, author, time }, until the person takes theirs or keeps the draft.
	theirs: null,
	saving: false,
	preview: null,
	stale: false, // the draft changed, and the preview is of the draft before
	// A read again of the dataset left the preview out (during a run, see
	// `refreshes.js`): the preview is of the dataset before, until `readWhenDue` reads it.
	behind: false,
	undo: 0, // how many changes the user can undo, and redo
	redo: 0
});

// What an agent wrote while the page was open, until the person says "Seen" (step A2
// of the plan of the centre pane). The page knows the workflow before a write from
// what it held, in memory only. After a reload it knows only the last write that the
// server keeps: its author and its time.
export const agentWrites = $state({
	steps: {}, // the mark of each step that an agent changed or added, see `markWrite`
	befores: {}, // { workflow, after, author, time }: the workflow before a write and after it, by its side of the changes (`beforeSide`)
	removed: [], // [{ id, name, author, time, side }]: a step that it removed from the centre
	last: null, // { author, time, revision }: the last write, by an agent, after a reload
	refused: {} // by the id of a step: { author } of the write that came before its take back
});
// The revisions of the writes that the page followed, so a news of one of them is not
// taken for the last write of before a reload.
let followed = new Set();
// The last write that the person saw after a reload, by dataset: "Seen" stays.
const SEEN = 'fractal-seen-write';

// The undo of the page: the JSON of each earlier draft. A burst of edits within
// COALESCE ms is one change. Nothing of it stays after a reload.
const COALESCE = 500;
let past = [];
let future = [];
let current = null; // the JSON of the draft after the last change
let burst = null; // the timer of the change that the user is making

let previewTimer = null;
let saveTimer = null;
let previewNumber = 0;
// The draft on the page is of one dataset: an answer for an earlier draft is not put.
let drafts = 0;
// The saves and the reads of the workflow run one after the other: each one starts
// from the revision that the one before left.
let line = Promise.resolve();
// The last write of the page that the server stored, for the save of a page that leaves.
let wrote = { name: null, revision: null };
// What the page read after a refused save, until the news of that write names its author.
let untold = null;

/** The revision `one` is after `other`. The server counts them: "7" is after "6". */
const after = (one, other) =>
	Number.isFinite(Number(one)) && Number.isFinite(Number(other)) ? Number(one) > Number(other) : one !== other;

function queue(work) {
	const next = line.then(work);
	line = next.catch(() => {});
	return next;
}

export function load(workflow, revision = null) {
	drafts++;
	previewNumber++;
	workflow.scans ??= [];
	workflow.steps ??= [];
	flow.saved = JSON.stringify(workflow);
	flow.revision = revision;
	flow.theirs = null;
	untold = null;
	flow.draft = workflow;
	past = [];
	future = [];
	current = flow.saved;
	clearTimeout(burst);
	burst = null;
	counts();
}

function counts() {
	flow.undo = past.length + (burst === null ? 0 : 1);
	flow.redo = future.length;
}

/** The end of a burst of edits: the draft as it is now is the last change. */
function settle() {
	clearTimeout(burst);
	burst = null;
	current = JSON.stringify($state.snapshot(flow.draft));
	counts();
}

function remember() {
	if (burst === null) {
		past.push(current);
		if (past.length > 200) past.shift();
		future = [];
	}
	clearTimeout(burst);
	burst = setTimeout(settle, COALESCE);
	counts();
}

function restore(text) {
	flow.draft = JSON.parse(text);
	current = text;
	counts();
	changed();
}

export function undo() {
	if (burst !== null) settle();
	if (!past.length) return;
	future.push(current);
	restore(past.pop());
}

export function redo() {
	if (burst !== null) settle();
	if (!future.length) return;
	past.push(current);
	restore(future.pop());
}

/** Put a whole new draft in place, as one change that the user can undo. */
export function replace(workflow) {
	if (burst !== null) settle();
	past.push(current);
	future = [];
	workflow.scans ??= [];
	workflow.steps ??= [];
	flow.draft = workflow;
	current = JSON.stringify(workflow);
	counts();
	changed();
}

/**
 * Put the workflow that another wrote in place of the draft, as one change that the
 * user can undo. The server holds it already: nothing is saved. An undo makes the
 * draft differ from it again, and that is an edit of the user, saved as any other.
 */
function take(workflow, revision) {
	if (burst !== null) settle();
	past.push(current);
	if (past.length > 200) past.shift();
	future = [];
	workflow.scans ??= [];
	workflow.steps ??= [];
	flow.draft = workflow;
	current = flow.saved = JSON.stringify(workflow);
	flow.revision = revision;
	counts();
	previewSoon();
}

/**
 * The server holds a workflow that the page did not write: read it. With no edit of
 * the page waiting, the page takes it. With one, both stay: `flow.theirs`.
 * The answer is what changed on the server, { before, after, revision, author }, for
 * the page to say it; null when the page holds that revision already.
 */
async function catchUp(news) {
	if (!page.name || !flow.draft) return null;
	const known = flow.theirs?.revision ?? flow.revision;
	if (news && known !== null && !after(news.revision, known)) {
		// Theirs was read before its news came, for the news of an earlier write.
		if (flow.theirs?.revision === news.revision && !flow.theirs.author) {
			flow.theirs.author = news.author ?? null;
			flow.theirs.time = news.time ?? null;
		}
		// The news of a write that the page read before the news came: its author.
		if (!untold || untold.revision !== news.revision) return null;
		const told = { ...untold, author: news.author ?? null, time: news.time ?? null };
		untold = null;
		if (flow.theirs?.revision === told.revision) Object.assign(flow.theirs, { author: told.author, time: told.time });
		return told;
	}
	const mine = drafts;
	const found = await readWorkflow(page.name);
	if (mine !== drafts || found.revision === known) return null;
	found.workflow.scans ??= [];
	found.workflow.steps ??= [];
	const author = news?.revision === found.revision ? (news.author ?? null) : null;
	// A copy: the page edits the workflow that it takes. From what the page last
	// said: a write that is not told yet is part of this change.
	const change = {
		before: untold?.before ?? $state.snapshot(flow.theirs?.workflow) ?? JSON.parse(flow.saved),
		after: JSON.parse(JSON.stringify(found.workflow)),
		revision: found.revision,
		author,
		time: news?.time ?? null
	};
	const draft = $state.snapshot(flow.draft);
	const text = JSON.stringify(draft);
	if (same(found.workflow, draft)) {
		// The other wrote what the page holds: nothing to choose, and nothing to save.
		flow.saved = text;
		flow.revision = found.revision;
		flow.theirs = null;
	} else if (!flow.theirs && text === flow.saved) {
		take(found.workflow, found.revision);
	} else {
		clearTimeout(saveTimer);
		flow.theirs = { workflow: found.workflow, revision: found.revision, author, time: news?.time ?? null };
	}
	// With no news, the write has no author yet: its news comes, and names it.
	untold = news ? null : change;
	return news ? change : null;
}

/**
 * The server says that the workflow was written: `news` is { revision, author, time }
 * of the last write. The write of the page itself is no news. The answer is as of
 * `catchUp`. It waits for a save of the page that is on its way: the news can come
 * before the answer of the save.
 */
export const follow = (news) => queue(() => catchUp(news));

/** Another wrote while an edit waited, and the person takes theirs: the draft of
 * the page is one undo away. The steps that an agent changed get their mark, from
 * the workflow that the page last saved. */
export function takeTheirs() {
	if (!flow.theirs) return;
	const { workflow, revision, author, time } = flow.theirs;
	const before = flow.saved ? JSON.parse(flow.saved) : null;
	flow.theirs = null;
	take($state.snapshot(workflow), revision);
	if (before && author?.kind === 'agent') markChange({ before, after: $state.snapshot(workflow), revision, author, time: time ?? null });
}

/** Another wrote while an edit waited, and the person keeps the draft: it is saved
 * over theirs, from their revision. */
export function keepMine() {
	if (!flow.theirs) return Promise.resolve();
	const { workflow, revision } = flow.theirs;
	flow.theirs = null;
	flow.saved = JSON.stringify($state.snapshot(workflow));
	flow.revision = revision;
	clearTimeout(saveTimer);
	return queue(save);
}

export function clear() {
	drafts++;
	previewNumber++;
	clearTimeout(previewTimer);
	clearTimeout(saveTimer);
	clearTimeout(burst);
	burst = null;
	flow.draft = null;
	flow.saved = '';
	flow.revision = null;
	flow.theirs = null;
	untold = null;
	flow.saving = false;
	flow.preview = null;
	flow.stale = false;
	flow.behind = false;
	agentWrites.steps = {};
	agentWrites.befores = {};
	agentWrites.removed = [];
	agentWrites.last = null;
	agentWrites.refused = {};
	followed = new Set();
}

export async function readPreview() {
	if (!page.name || !flow.draft) return;
	const number = ++previewNumber;
	flow.behind = false;
	// With `new`: each node that the next run creates, for the tree of the dataset.
	const preview = await api.post(path('/preview'), { workflow: $state.snapshot(flow.draft), new: true });
	if (number !== previewNumber) return;
	flow.preview = preview;
	flow.stale = false;
}

/** A read again of the dataset left the preview out: it is of the dataset before. */
export function skipPreview() {
	flow.behind = true;
}

let due = null;
/**
 * Read the preview when it is behind the dataset and `needed()` says that the page
 * needs it: the centre comes to the plan, or the run ends. Until its answer, the
 * views say that the preview is of before, as after an edit. One watch for the life
 * of the page: `needed` is the same rule for every dataset.
 */
export function readWhenDue(needed) {
	due ??= $effect.root(() => {
		$effect(() => {
			if (!flow.behind || !flow.draft || !needed()) return;
			untrack(() => {
				flow.stale = true;
				readPreview().catch(fail);
			});
		});
	});
}

// One save, from the revision that the page read. A save that the server refuses
// because another wrote since (409) stores nothing: the page reads theirs. Nothing
// is saved while the person has not chosen between theirs and the draft.
async function save() {
	if (!page.name || !flow.draft || flow.theirs) return;
	const workflow = $state.snapshot(flow.draft);
	const text = JSON.stringify(workflow);
	if (text === flow.saved) return;
	const mine = drafts;
	const name = page.name;
	flow.saving = true;
	try {
		const { revision } = await writeWorkflow(name, workflow, flow.revision);
		wrote = { name, revision };
		if (mine === drafts) {
			flow.saved = text;
			flow.revision = revision;
		}
	} catch (error) {
		if (error.status !== 409) fail(error);
		else if (mine === drafts) await catchUp(null).catch(fail);
	} finally {
		if (mine === drafts) flow.saving = false;
	}
}

/**
 * Send the draft now when the server does not hold it: the page leaves the dataset.
 * The name and the draft are read before the first wait, so the caller can clear
 * the page at once. The promise ends when the server holds the draft.
 */
export function flush() {
	clearTimeout(saveTimer);
	// A draft that waits for the choice of the person is not saved: it would go
	// over theirs.
	if (!page.name || !flow.draft || flow.theirs) return line;
	const name = page.name;
	const read = flow.revision;
	const workflow = $state.snapshot(flow.draft);
	if (JSON.stringify(workflow) === flow.saved) return line;
	// After the save that is on its way, and from the revision that it made. When
	// another wrote since, the server keeps theirs: nobody is there to choose.
	return queue(() => {
		const revision = wrote.name === name && read !== null && after(wrote.revision, read) ? wrote.revision : read;
		return writeWorkflow(name, workflow, revision).catch((error) => {
			if (error.status !== 409) fail(error);
		});
	});
}

/** The draft changed: the preview reads the draft soon, the server stores it, and
 * the user can undo it. */
export function edited() {
	remember();
	changed();
}

function previewSoon() {
	// The preview on the page is of an earlier draft until the server answers.
	flow.stale = true;
	clearTimeout(previewTimer);
	previewTimer = setTimeout(() => readPreview().catch(fail), 150);
}

function changed() {
	previewSoon();
	clearTimeout(saveTimer);
	saveTimer = setTimeout(() => queue(save), 500);
}

/**
 * Save the draft now: a request that needs the workflow of the page on the server
 * waits for it. Refused while the server holds the workflow of another and the
 * person has not chosen: a run would start their workflow, and the page shows the
 * draft.
 */
export async function saveNow() {
	clearTimeout(saveTimer);
	await queue(save);
	if (flow.theirs) throw new Error('The workflow changed while you were editing: take theirs or keep yours first.');
}

/**
 * Mark what a write of an agent changed, after the page followed it: `change` is the
 * answer of `follow`, `news` the last write that the server told. `shown`: the step
 * or the scan in the step editor before the write, or null. The answer: 'removed'
 * when the write removed it, 'changed' when the page took a write of an agent, else
 * null. A write that waits in `flow.theirs` gets its mark when the person takes it
 * (`takeTheirs`): until then `Theirs.svelte` says it.
 */
export function marked(change, news, shown = null) {
	if (!change) {
		// The news of a write that the page holds already: after a reload, who wrote last.
		if (news && news.revision === flow.revision && !followed.has(news.revision)) {
			const agent = news.author?.kind === 'agent' && seenOf(page.name) !== news.revision;
			agentWrites.last = agent ? { author: news.author.name, time: news.time ?? null, revision: news.revision } : null;
		}
		return null;
	}
	followed.add(change.revision);
	if (change.author?.kind !== 'agent' || flow.theirs?.revision === change.revision) return null;
	const removed = markChange(change);
	const gone = removed.find((one) => one.id === shown);
	if (!gone) return 'changed';
	const side = beforeSide(change.revision);
	agentWrites.removed = [...agentWrites.removed.filter((one) => one.id !== gone.id), { ...gone, author: change.author.name, time: change.time, side }];
	return 'removed';
}

/** The marks of a write of an agent that the page took. The answer: the steps and
 * the scans that it removed, as `markWrite` says them. */
function markChange(change) {
	agentWrites.last = null;
	const author = change.author.name;
	const side = beforeSide(change.revision);
	const { marks, removed } = markWrite(agentWrites.steps, { before: change.before, after: change.after, author, time: change.time, side });
	const write = { workflow: change.before, after: change.after, author, time: change.time };
	agentWrites.befores = { ...agentWrites.befores, [side]: write };
	agentWrites.steps = marks;
	return removed;
}

/** The mark of a step that an agent changed, while the step is not as it was before
 * the write (an undo, or the person, can make it so): { author, time, side, last,
 * added, words }; or null. `words`: what the agent wrote, from before its first write
 * to after its last one, as `writeWords` says them: an edit of the person since is
 * not theirs. */
export function agentMark(id) {
	const mark = agentWrites.steps[id];
	const before = mark ? agentWrites.befores[mark.side]?.workflow : null;
	if (!mark || !flow.draft || !stepWords(before, flow.draft, id)) return null;
	const words = stepWords(before, agentWrites.befores[mark.last]?.after, id);
	return words ? { ...mark, words } : null;
}

/** What a step that an agent removed from the centre says, while the workflow does
 * not hold it again: `writeWords` of the write, or null. */
export function removedWords(one) {
	const write = agentWrites.befores[one.side];
	if (!flow.draft || !write || !stepWords(write.workflow, flow.draft, one.id)) return null;
	return stepWords(write.workflow, write.after, one.id);
}

/**
 * A side of the changes that is the workflow before a write of an agent: { side,
 * workflow }, `side` as `sideOf` of the versions gives one. After a reload the page
 * no longer holds it: the side is not known, and its workflow is null. Null for any
 * other side.
 */
export function heldSide(id) {
	if (!isBeforeSide(id)) return null;
	const held = agentWrites.befores[id];
	const label = held ? AGENT_CHANGED.side(held.author, when(held.time)) : id;
	return { side: { id, label, time: held?.time ?? null, known: Boolean(held), now: false, held: true }, workflow: held?.workflow ?? null };
}

/** The person saw what an agent changed in a step: its mark and its notice go. */
export function seenStep(id) {
	const { [id]: _, ...rest } = agentWrites.steps;
	agentWrites.steps = rest;
	refusedOf(id, null);
}

/** The take back of a step was refused (`author`: { author }), or no longer is (null). */
function refusedOf(id, author) {
	const { [id]: _, ...rest } = agentWrites.refused;
	agentWrites.refused = author ? { ...rest, [id]: author } : rest;
}

/** The person saw that an agent removed a step from the centre. */
export function seenRemoved(id) {
	agentWrites.removed = agentWrites.removed.filter((one) => one.id !== id);
}

function seenOf(name) {
	try {
		return JSON.parse(globalThis.localStorage?.getItem(SEEN) || '{}')[name] ?? null;
	} catch {
		return null;
	}
}

/** The person saw the last write of an agent, after a reload: a reload does not
 * show it again. */
export function seenLast() {
	const last = agentWrites.last;
	agentWrites.last = null;
	if (!last || !page.name) return;
	try {
		const kept = JSON.parse(globalThis.localStorage?.getItem(SEEN) || '{}');
		globalThis.localStorage?.setItem(SEEN, JSON.stringify({ ...kept, [page.name]: last.revision }));
	} catch {
		// No storage: the notice comes back after a reload.
	}
}

/**
 * "Take it back": the values of before the writes of the agent, for one step, as one
 * change that undo takes back, saved from the revision that the page read
 * (`If-Match`). The answer: { state, author }. `state`: 'taken'; 'refused' when
 * another wrote the workflow since the page read it (the page takes theirs, and
 * nothing of the take back stays), with the name of the agent when the page knows
 * it, which `agentWrites.refused` keeps for the notice; or 'failed'.
 */
export async function takeBackStep(id) {
	const mark = agentWrites.steps[id];
	const before = mark ? agentWrites.befores[mark.side]?.workflow : null;
	const workflow = before && !flow.theirs ? takeBack($state.snapshot(flow.draft), before, id) : null;
	if (!workflow) return { state: 'failed', author: null };
	refusedOf(id, null);
	replace(workflow);
	try {
		await saveNow();
	} catch (error) {
		if (!flow.theirs) {
			fail(error);
			return { state: 'failed', author: null };
		}
		const author = flow.theirs.author?.kind === 'agent' ? (flow.theirs.author.name ?? null) : null;
		undo();
		takeTheirs();
		refusedOf(id, { author });
		return { state: 'refused', author };
	}
	seenStep(id);
	return { state: 'taken', author: null };
}

export const dirty = () => flow.draft !== null && JSON.stringify(flow.draft) !== flow.saved;

export const stepState = (id) => flow.preview?.preview?.steps.find((one) => one.step === id);
export const stepCounts = (id) => flow.preview?.counts?.find((one) => one.step === id);


