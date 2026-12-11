// The words of the page, in one place. The states are shared by every pane: the
// outline, the editor, the graph, the tree and the runs say a state with the same
// word, and a test reads the key of a state (`data-state`), never its word. A key
// says what the state means; its colour is `scale`, one of the states of the scale of
// colours (`lib/ui/states.js`), so two states can share a colour and keep their keys.
// Pure, with tests for `node --test`.

/**
 * The states, by key: `label` heads a chip on its own ("Re-runs"), `word` follows a
 * count ("6 re-run"), `scale` is its colour in the scale of `lib/ui/states.js` (null:
 * a colour of its own, not in the scale), `tone` is the class of its colour today,
 * and `title` says what it means, for a tooltip.
 */
export const STATES = {
	exists: { label: 'Exists', word: 'exist', scale: 'exists', tone: 'ok', title: 'Jobs that ran: their nodes exist, and the next run keeps them.' },
	new: { label: 'New', word: 'new', scale: 'new', tone: 'accent', title: 'The next run creates it.' },
	rerun: { label: 'Re-runs', word: 're-run', scale: 'rerun', tone: 'warn', title: 'The next run deletes it and creates it again.' },
	queued: { label: 'Queued', word: 'queued', scale: 'queued', tone: '', title: 'It waits for another job of the run to end.' },
	running: { label: 'Running', word: 'running', scale: 'running', tone: 'accent', title: 'A job runs now.' },
	blocked: { label: 'Blocked', word: 'blocked', scale: 'blocked', tone: 'warn', title: 'An argument of its job has no node.' },
	failed: { label: 'Failed', word: 'failed', scale: 'failed', tone: 'refuse', title: 'Its job failed in the last run.' },
	deleted: { label: 'Deleted', word: 'deleted', scale: 'deleted', tone: 'refuse', title: 'The next run deletes it, and no job creates it again.' },
	torun: { label: 'To run', word: 'to run', scale: 'new', tone: 'accent', title: 'Jobs that a run starts now: their nodes are new, or created again.' },
	maybe: { label: 'Maybe deleted', word: 'maybe deleted', scale: 'rerun', tone: 'warn', title: 'The next run can delete it: the answer waits for a step that is not closed.' },
	cleared: { label: 'Data removed', word: 'with their data removed', scale: null, tone: 'temp', title: 'An intermediate node: the next run removes its data when no later job needs it.' },
	refused: { label: 'Refused', word: 'refused', scale: 'failed', tone: 'refuse', title: 'The server refuses its job.' },
	current: { label: 'Up to date', word: 'up to date', scale: 'exists', tone: 'ok', title: 'Every job of the step ran: the next run starts none of it.' },
	none: { label: 'No input', word: 'no input', scale: 'queued', tone: '', title: 'No node matches the input of the step: it has no job.' }
};

/** The counts of a step in the preview: the key of the count in the answer of the
 * preview, and the state that it says. In the order of the outline; a pane with
 * another order picks them with `countsOf`. */
export const STEP_COUNTS = [
	['jobs', 'torun'],
	['waiting', 'queued'],
	['exist', 'exists'],
	['blocked', 'blocked'],
	['refused', 'refused']
].map(([key, state]) => ({ key, state, word: STATES[state].word, title: STATES[state].title }));

/** The counts of a step in the order of `keys`: `countsOf('jobs', 'exist')`. */
export const countsOf = (...keys) => keys.map((key) => STEP_COUNTS.find((one) => one.key === key));

/** The scan of raw data: whether it has read its source yet. */
export const SCAN = {
	scanned: { label: 'Scanned', tone: 'ok', title: 'The scan read its source: the first step takes its nodes.' },
	unscanned: { label: 'Not scanned', tone: 'warn', title: 'The scan has not read its source yet: no run can start before it.' }
};

/** A step whose nodes are intermediate: a run removes their data when no later job
 * needs it. */
export const TEMPORARY = {
	label: 'Intermediate',
	title: 'An intermediate step: a run removes the data of its nodes when no later job needs it.'
};

/** The word of a count of a state: "8 queued". */
export const counted = (count, state) => `${count} ${STATES[state]?.word ?? state}`;

// The words that every part of the runs shares (they were `lib/run/words.js`).

/** The tone of the state of a run or of a job. */
export const TONE = {
	complete: 'ok',
	incomplete: 'warn',
	stopped: 'refuse',
	active: 'accent',
	done: 'ok',
	failed: 'refuse',
	running: 'accent',
	submitted: ''
};

export const clock = (text) => (text ? new Date(text).toLocaleTimeString() : '');

export const seconds = (from, to) => (from && to ? `${((new Date(to) - new Date(from)) / 1000).toFixed(1)} s` : '');

export const where = (ref) => `${ref.path}${ref.id ? ` · ${ref.id}` : ''}`;

/** The words of the form of the parameters of a task. */
export const PARAMS = {
	none: 'none',
	noneTitle: 'No value: the task decides.',
	noParameters: 'No parameters.',
	required: 'required',
	default: 'default',
	changed: 'Not the default',
	reset: 'reset',
	resetTitle: 'Back to the default of the task',
	asJson: 'JSON',
	asJsonTitle: 'Edit the value as JSON',
	asFields: 'Fields',
	notInSchema: 'Not in the schema',
	remove: 'Remove',
	outOfRange: 'Out of range',
	nextRun: 'Next run',
	nothingToRun: 'nothing to run',
	cannotRun: 'cannot run',
	reason: 'reason',
	reasons: 'reasons',
	deletes: 'deletes',
	kept: 'kept',
	pending: 'Next run: …',
	readable: 'Output paths can use'
};
