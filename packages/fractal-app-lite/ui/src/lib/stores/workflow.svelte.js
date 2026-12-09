// The workflow of the dataset on the page: the draft that the user edits, the JSON
// that the server holds, and the preview of the draft.
import { api } from '../api.js';
import { page, path, fail } from './page.svelte.js';

export const flow = $state({
	draft: null, // the workflow as the user edits it
	saved: '', // the JSON of the workflow that the server holds
	saving: false,
	preview: null,
	stale: false, // the draft changed, and the preview is of the draft before
	open: null, // the id of the open step card
	highlight: null, // { step, argument }: the nodes to mark in the tree
	undo: 0, // how many changes the user can undo, and redo
	redo: 0
});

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

export function load(workflow) {
	drafts++;
	previewNumber++;
	workflow.scans ??= [];
	workflow.steps ??= [];
	flow.saved = JSON.stringify(workflow);
	flow.draft = workflow;
	flow.open = workflow.steps[0]?.id ?? null;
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

export function clear() {
	drafts++;
	previewNumber++;
	clearTimeout(previewTimer);
	clearTimeout(saveTimer);
	clearTimeout(burst);
	burst = null;
	flow.draft = null;
	flow.saved = '';
	flow.saving = false;
	flow.preview = null;
	flow.stale = false;
	flow.highlight = null;
}

export async function readPreview() {
	if (!page.name || !flow.draft) return;
	const number = ++previewNumber;
	const preview = await api.post(path('/preview'), { workflow: $state.snapshot(flow.draft) });
	if (number !== previewNumber) return;
	flow.preview = preview;
	flow.stale = false;
}

async function save() {
	if (!page.name || !flow.draft) return;
	const workflow = $state.snapshot(flow.draft);
	const text = JSON.stringify(workflow);
	if (text === flow.saved) return;
	const mine = drafts;
	flow.saving = true;
	try {
		await api.put(path('/workflow'), workflow);
		if (mine === drafts) flow.saved = text;
	} catch (error) {
		fail(error);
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
	if (!page.name || !flow.draft) return Promise.resolve();
	const workflow = $state.snapshot(flow.draft);
	if (JSON.stringify(workflow) === flow.saved) return Promise.resolve();
	return api.put(path('/workflow'), workflow).catch(fail);
}

/** The draft changed: the preview reads the draft soon, the server stores it, and
 * the user can undo it. */
export function edited() {
	remember();
	changed();
}

function changed() {
	// The preview on the page is of an earlier draft until the server answers.
	flow.stale = true;
	clearTimeout(previewTimer);
	previewTimer = setTimeout(() => readPreview().catch(fail), 150);
	clearTimeout(saveTimer);
	saveTimer = setTimeout(save, 500);
}

export async function saveNow() {
	clearTimeout(saveTimer);
	await save();
}

export const dirty = () => flow.draft !== null && JSON.stringify(flow.draft) !== flow.saved;

export const stepState = (id) => flow.preview?.preview?.steps.find((one) => one.step === id);
export const stepCounts = (id) => flow.preview?.counts?.find((one) => one.step === id);

/** A value for each required parameter of a schema, so that a new step is valid soon. */
export function defaults(schema) {
	const values = {};
	for (const [name, property] of Object.entries(schema?.properties || {})) {
		if (property.default !== undefined) values[name] = property.default;
		else if ((schema.required || []).includes(name)) {
			values[name] = property.type === 'string' ? name.replace(/_name$/, '') : 0;
		}
	}
	return values;
}

export function uniqueId(base, taken) {
	let id = base;
	let number = 1;
	while (taken.includes(id)) id = `${base}_${++number}`;
	return id;
}
