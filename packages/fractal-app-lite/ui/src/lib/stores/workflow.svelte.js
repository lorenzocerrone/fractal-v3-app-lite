// The workflow of the dataset on the page: the draft that the user edits, the JSON
// that the server holds, and the preview of the draft.
import { api } from '../api.js';
import { page, path, fail } from './page.svelte.js';

export const flow = $state({
	draft: null, // the workflow as the user edits it
	saved: '', // the JSON of the workflow that the server holds
	saving: false,
	preview: null,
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

export function load(workflow) {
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
	flow.draft = null;
	flow.preview = null;
	flow.highlight = null;
}

export async function readPreview() {
	if (!page.name || !flow.draft) return;
	const number = ++previewNumber;
	const preview = await api.post(path('/preview'), { workflow: $state.snapshot(flow.draft) });
	if (number === previewNumber) flow.preview = preview;
}

async function save() {
	if (!page.name || !flow.draft) return;
	const workflow = $state.snapshot(flow.draft);
	const text = JSON.stringify(workflow);
	if (text === flow.saved) return;
	flow.saving = true;
	try {
		await api.put(path('/workflow'), workflow);
		flow.saved = text;
	} catch (error) {
		fail(error);
	} finally {
		flow.saving = false;
	}
}

/** The draft changed: the preview reads the draft soon, the server stores it, and
 * the user can undo it. */
export function edited() {
	remember();
	changed();
}

function changed() {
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
