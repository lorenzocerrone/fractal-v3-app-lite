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

// The words of the bindings of a step: how a node argument takes its nodes.

/** A relation of a selection, in words: the node that it gives, to the node that it
 * starts from ("it"). `title` says the name of the specification, for a tooltip. */
export const RELATIONS = {
	derived_from: { label: 'made from it', title: 'derived_from: a node that a job made from it' },
	descendant_of: { label: 'inside it', title: 'descendant_of: a node inside it in the dataset' },
	ancestor_of: { label: 'that holds it', title: 'ancestor_of: a node that holds it in the dataset' },
	sibling_of: { label: 'next to it', title: 'sibling_of: a node with the same parent' }
};

/** The ways a secondary argument takes its node: by the rule of the task, by a
 * relation, or from a list of entries. */
export const BINDING_MODES = {
	default: { label: 'Auto', title: 'The rule of the task picks the node.' },
	related: { label: 'Related to', title: 'A node related to the input, through one relation or more.' },
	from: { label: 'From', title: 'A node of the outputs that you name.' }
};

/** The toggle of an intermediate step, in the editor of a step. */
export const INTERMEDIATE_TOGGLE = {
	label: 'Intermediate (cleaned up)',
	title: TEMPORARY.title
};

/** The words of the editor of a step, around its bindings. */
export const BINDING = {
	runsOncePer: 'Runs once per',
	override: 'Override',
	backToAuto: 'Back to Auto',
	advancedFilter: 'Advanced filter',
	example: 'Example',
	firstInput: 'First input'
};

/** The button that reads the raw data: the same words in the bar and in the editor
 * of a scan. */
export const SCAN_ACTION = { label: 'Scan raw data', working: 'Scanning…' };

/** The words of the dataset pane: its views, its lenses, and its empty states. */
export const DATASET = {
	title: 'Dataset',
	nodes: 'nodes',
	views: {
		tree: { label: 'Tree', title: 'The nodes of the dataset as a tree' },
		plate: { label: 'Plate', title: 'The wells of each plate, in the colour of their state' }
	},
	viewsLabel: 'How the dataset is shown',
	lensesLabel: 'What the marks show',
	lenses: {
		next: { label: 'Next run', title: 'What the next run changes' },
		in: { label: 'Inputs', title: 'The nodes that the step in the editor takes' },
		out: { label: 'Outputs', title: 'The nodes that the step in the editor made, and the ones it makes next' },
		run: { label: 'Run', title: 'The nodes that the run on the page made' },
		all: { label: 'None', title: 'No mark' }
	},
	argument: 'Each input',
	only: 'Only these',
	onlyTitle: 'Show only the marked nodes, and the nodes that hold them',
	selectItem: 'Select an item',
	selectHint: 'The arrow keys move in the tree.',
	missing: 'Not in the dataset',
	empty: 'The dataset is empty.',
	noPlate: 'No plate yet: the scan of the raw data creates it.',
	nodeArgument: 'The input that the marks show',
	syncRead: (count) => `The sync read ${count} nodes.`,
	syncMissing: 'Missing on disk',
	syncUnlisted: 'On disk, but in no list of the dataset',
	dismiss: 'Dismiss',
	/** The name of a type with a count: "1 well", "12 wells"; "auxiliary" stays. */
	typeCount: (count, type) => `${count} ${count === 1 || type === 'auxiliary' ? type : `${type}s`}`,
	noData: 'No data',
	noDataTitle: 'An intermediate node: a run removed its data.',
	inside: 'inside',
	marked: 'marked',
	sync: 'Sync',
	syncing: 'Syncing…',
	syncTitle: 'Read the dataset on disk again: the disk is authoritative',
	fold: 'Fold the dataset pane'
};

/** The words of the plate view. */
export const PLATE = {
	well: 'Well',
	empty: 'Empty',
	marked: 'marked',
	open: 'Open in the tree',
	legend: 'The wells by state'
};

// The words of the comparison: two results that no number tells apart, side by
// side, and the choice of a person.

/** The page of the comparisons of a project, and of one comparison. */
export const COMPARE = {
	title: 'Compare',
	back: 'Back to the project',
	all: 'All comparisons',
	asks: (name) => `${name} asks`,
	image: 'Image',
	label: 'Label',
	show: 'Show',
	withLabels: 'Labels',
	withLabelsTitle: 'The image, with the label of each side over it.',
	imageOnly: 'Image only',
	imageOnlyTitle: 'The image alone, with no label over it.',
	together: 'Drag to move, wheel to zoom: the two views move together.',
	keep: (letter) => `Keep ${letter}`,
	keepTitle: (letter) => `Choose ${letter} as the better result. The choice is final.`,
	kept: 'Kept',
	notKept: 'Not kept',
	open: 'Waiting for your choice',
	chosen: (letter) => `You kept ${letter}`,
	alreadyChosen: 'This comparison already had its choice: it stands.',
	labelMissing: 'The viewer did not find this label on the image.',
	labelElsewhere: 'The viewer cannot draw this label over the image: it shows the image alone.',
	starts: 'The viewer starts…',
	cannotOpen: 'The viewer cannot open this image',
	loadAgain: 'Load again',
	loadAgainTitle: 'Ask where the files are again, and load the two viewers again.',
	loading: 'Loading…',
	noProject: (name) => `No project ${name}`,
	noProjectHelp: 'The application knows no project with this name.',
	toProjects: 'Go to the projects',
	none: (id) => `No comparison ${id}`,
	noneHelp: 'This project has no comparison with this name.',
	openOnes: 'Waiting for a choice',
	noneOpen: 'No comparison waits for a choice.',
	chosenOnes: 'Chosen',
	openIt: 'Open',
	fresh: 'New comparison',
	freshHelp: 'Two labels of one image, side by side. You keep the better one.',
	nothingToCompare: 'No image has two labels yet: a comparison needs two labels of one image.',
	labelOf: (letter) => `Label ${letter}`,
	choose: 'Choose…',
	question: 'Question',
	defaultQuestion: 'Which label is better?',
	start: 'Compare'
};

/** The words of the named versions of the workflow: the panel, and who made each. */
export const VERSIONS = {
	title: 'Versions',
	rail: 'versions',
	railTitle: 'The named versions of the workflow',
	close: 'Close the versions',
	save: 'Save version…',
	saveTitle: 'Keep the workflow as it is now under a name, to come back to it',
	name: 'Name',
	namePlaceholder: 'Before the trials',
	saveIt: 'Save',
	cancel: 'Cancel',
	empty: 'No version yet. Save one before an experiment: to restore it is the way back.',
	person: 'Person',
	personTitle: 'A person saved it.',
	agent: 'Agent',
	agentTitle: (name) => `${name}, an agent, saved it.`,
	run: 'Run',
	runTitle: 'The workflow that this run used.',
	same: 'The same as now',
	changes: (count) => `${count} ${count === 1 ? 'change' : 'changes'} since`,
	since: 'Since this version:',
	restore: 'Restore',
	restoreTitle: 'This version takes the place of the workflow. Undo brings yours back.',
	restoreHeld: 'Take theirs or keep yours first.',
	reading: 'Reading…'
};

/** The words of the offer to open a comparison that waits for the person. */
export const ASKS = {
	one: (agent) => (agent ? `${agent} asks you to compare two results` : 'A comparison waits for your choice'),
	many: (count) => `${count} comparisons wait for your choice`,
	open: 'Open',
	later: 'Later',
	laterTitle: 'Hide this until another comparison is opened'
};
