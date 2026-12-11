// The words of the page, in one place. The states are shared by every pane: the
// outline, the editor, the graph, the tree and the runs say a state with the same
// word, and a test reads the key of a state (`data-state`), never its word. The keys
// are the ones of the scale of colours (`lib/ui/states.js`) where the scale has one.
// Pure, with tests for `node --test`.

/**
 * The states, by key: `label` heads a chip on its own ("Re-runs"), `word` follows a
 * count ("6 re-run"), `tone` is the class of its colour today, and `title` says what
 * it means, for a tooltip.
 */
export const STATES = {
	exists: { label: 'Exists', word: 'exist', tone: 'ok', title: 'Jobs that ran: their nodes exist, and the next run keeps them.' },
	new: { label: 'New', word: 'new', tone: 'accent', title: 'The next run creates it.' },
	rerun: { label: 'Re-runs', word: 're-run', tone: 'warn', title: 'The next run deletes it and creates it again.' },
	queued: { label: 'Queued', word: 'queued', tone: '', title: 'It waits for another job of the run to end.' },
	running: { label: 'Running', word: 'running', tone: 'accent', title: 'A job runs now.' },
	blocked: { label: 'Blocked', word: 'blocked', tone: 'warn', title: 'An argument of its job has no node.' },
	failed: { label: 'Failed', word: 'failed', tone: 'refuse', title: 'Its job failed in the last run.' },
	deleted: { label: 'Deleted', word: 'deleted', tone: 'refuse', title: 'The next run deletes it, and no job creates it again.' },
	maybe: { label: 'Maybe deleted', word: 'maybe deleted', tone: 'warn', title: 'The next run can delete it: the answer waits for a step that has not run yet.' },
	cleared: { label: 'Data removed', word: 'with their data removed', tone: 'temp', title: 'An intermediate node: the next run removes its data when no later job needs it.' },
	refused: { label: 'Refused', word: 'refused', tone: 'refuse', title: 'The server refuses its job.' },
	current: { label: 'Up to date', word: 'up to date', tone: 'ok', title: 'Every job of the step ran: the next run starts none of it.' },
	none: { label: 'No input', word: 'no input', tone: '', title: 'No node matches the input of the step: it has no job.' }
};

/** The counts of a step in the preview, in the order of a row: the key of the count
 * in the answer of the preview, and the state that it says. "8 to run" is the one
 * count that is not the word of its state: the jobs that start now, new or again. */
export const STEP_COUNTS = [
	['jobs', 'new', 'to run', 'Jobs that a run starts now.'],
	['waiting', 'queued'],
	['exist', 'exists'],
	['blocked', 'blocked'],
	['refused', 'refused']
].map(([key, state, word = STATES[state].word, title = STATES[state].title]) => ({ key, state, word, title }));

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
