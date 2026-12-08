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
	highlight: null // { step, argument }: the nodes to mark in the tree
});

let previewTimer = null;
let saveTimer = null;
let previewNumber = 0;

export function load(workflow) {
	workflow.scans ??= [];
	workflow.steps ??= [];
	flow.saved = JSON.stringify(workflow);
	flow.draft = workflow;
	flow.open = workflow.steps[0]?.id ?? null;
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

/** The draft changed: the preview reads the draft soon, and the server stores it. */
export function edited() {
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
