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

/** The pick of the colour of a step or a scan (`workspace/ColourPick.svelte`). */
export const COLOUR_PICK = {
	label: 'Colour',
	title: 'The colour of this step in the page, for this project',
	automatic: 'Automatic',
	automaticTitle: 'The colour by the order of the steps; grey for a scan'
};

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
		next: { label: 'Next run', title: 'What the next run changes, in the colours of the steps' },
		in: { label: 'Inputs', title: 'The nodes that the step in the editor takes' },
		out: { label: 'Outputs', title: 'The nodes that the step in the editor made, and the ones it makes next' },
		run: { label: 'Run', title: 'The nodes that the run on the page made' },
		all: { label: 'Show all', title: 'Every node in the colour of the step that made it' }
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

/** A comparison in the centre, and the form of a new one (`COMPARISON` has the rest). */
export const COMPARE = {
	all: 'All comparisons',
	asks: (name) => `${name} asks`,
	image: 'Image',
	label: 'Label',
	show: 'Show',
	withLabels: 'Labels',
	withLabelsTitle: 'The image, with the label of each side over it.',
	imageOnly: 'Image only',
	imageOnlyTitle: 'The image alone, with no label over it.',
	keep: (letter) => `Keep ${letter}`,
	keepTitle: (letter) => `Choose ${letter} as the better result. The choice is final.`,
	kept: 'Kept',
	notKept: 'Not kept',
	alreadyChosen: 'This comparison already had its choice: it stands.',
	labelMissing: 'The viewer did not find this label on the image.',
	labelElsewhere: 'The viewer cannot draw this label over the image: it shows the image alone.',
	starts: 'The viewer starts…',
	cannotOpen: 'The viewer cannot open this image',
	loadAgain: 'Load again',
	loadAgainTitle: 'Ask where the files are again, and load the two viewers again.',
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
	open: 'Open',
	later: 'Later',
	laterTitle: 'Hide this until another comparison is opened'
};

// The words of the bar, the outline, the graph, the runs and the record of a node.

/** The bar of a project, and the button of the runs. */
export const BAR = {
	saved: 'Saved',
	saving: 'Saving…',
	undoTitle: 'Undo a change of the workflow (Ctrl or ⌘ Z)',
	redoTitle: 'Redo (Ctrl or ⌘ Shift Z)',
	projectTitle: 'The title and the description of the project',
	cannotRun: 'Cannot run',
	why: 'Why?',
	whyTitle: 'The reasons are in the plan of the next run',
	scanTitle: 'The scan reads the raw data: the first step takes the nodes that it finds'
};

/** The outline of the workflow, and its graph. */
export const OUTLINE = {
	title: 'Workflow',
	scans: 'Scans',
	steps: 'Steps',
	views: {
		list: { label: 'List', title: 'The scans and the steps in order' },
		graph: { label: 'Graph', title: 'The steps as a graph: what each one takes from the others' }
	},
	viewsLabel: 'The outline as a list or as a graph',
	fold: 'Fold the outline of the workflow',
	noTask: 'No such task',
	noTaskTitle: 'No registered task package has the task of this step',
	addScan: '+ Scan…',
	addStep: '+ Step…',
	addStepTitle: 'The new step comes after the step in the editor',
	noTasks: 'Register a task package in Tasks to add a step.',
	scanMark: 'A scan'
};

/** The graph of the workflow: its edges and the progress of a run in its boxes. */
export const GRAPH = {
	kinds: { primary: 'Main input', secondary: 'Other input', indirect: 'Condition or filter' },
	legend: 'What the lines say',
	approx: '≈',
	pending: 'The counts are not final: a step before has not run yet.',
	open: (argument) => `Click to open ${argument}`,
	progress: (done, total) => `${done} of ${total} jobs done`,
	failed: (count) => `${count} ${count === 1 ? 'job' : 'jobs'} failed`
};

/** The graph in the look: what a card says beside the words of the outline, and
 * the legend under the graph (board T1; during a run, T4). */
export const GRAPH_LOOK = {
	done: (done, total) => `${done} / ${total}`,
	label: 'the steps as a graph',
	waiting: '…',
	marks: { changed: 'changed', added: 'added' },
	legend: 'What the graph says',
	runsNext: 'runs next',
	running: 'running · done / total',
	exists: 'exists',
	kinds: { primary: 'main input', secondary: 'another input', indirect: 'condition or filter' },
	types: { image: 'images', label: 'labels', table: 'tables' }
};

/** The window of the graph, which moves and zooms (board N). */
export const GRAPH_ZOOM = {
	window: 'The graph: drag or two fingers to move it, a wheel or a pinch to zoom; the arrows go along the edges, + − 0 zoom',
	controls: 'Zoom',
	zoomOut: 'Zoom out',
	zoomIn: 'Zoom in',
	zoom: (percent) => `${percent}%`,
	fit: 'Fit all',
	fitTitle: 'The whole graph in the window',
	fitNext: 'Fit what runs',
	fitNextTitle: 'The steps that the next run runs again, in the window',
	full: '100%',
	fullTitle: 'At 100%',
	again: (count, total) => `${count} of ${total} ${total === 1 ? 'step runs' : 'steps run'} again`,
	dropped: (percent) => `Names are dropped below ${percent}%`
};

/** The workflow as a whole, above the editor. */
export const WORKFLOW_BAR = {
	filters: 'Filters',
	filtersTitle: 'Conditions with a name, for the selections of every step',
	sources: 'Sources',
	sourcesTitle: 'Lists of outputs with a name, for the selections of every step',
	menu: 'The workflow as a file',
	export: 'Export…',
	exportTitle: 'Save the workflow as a JSON file',
	import: 'Import…',
	importTitle: 'Read a workflow from a JSON file: the server checks it first'
};

/** The runs, in their drawer. A head of a table is short, its title says it all. */
export const RUNS = {
	title: 'Runs',
	nextRun: 'Next run',
	run: (number) => `Run ${number}`,
	noRun: 'No run yet',
	noRunHint: 'No run yet. The Run button on the bar starts one.',
	log: 'Log',
	history: 'History',
	invalid: 'The workflow is not valid',
	scanFirst: 'Scan the raw data first',
	cannotRun: (count) => `Cannot run · ${count} ${count === 1 ? 'reason' : 'reasons'}`,
	fold: 'Fold the runs',
	show: 'Show the runs',
	fill: 'Fill the page',
	unfill: 'Show the workflow and the dataset again',
	step: 'Step',
	done: 'Done',
	doneTitle: 'Jobs that ended well',
	runningTitle: 'Jobs that run, or wait for a place to run',
	notApplied: 'Not applied',
	notAppliedTitle: 'Changes of a job that the apply refused',
	upToDate: '✓',
	theirNodes: 'Show its nodes',
	theirNodesTitle: 'Mark the nodes of this run in the dataset',
	before: 'The run before',
	after: 'The run after',
	exploreResults: 'Explore results',
	exploreResultsTitle: 'The feature tables of the plate in the explorer, in a window of the browser',
	jobs: 'Jobs',
	failedOnly: 'Failed only',
	node: 'Node',
	state: 'State',
	time: 'Time',
	started: 'Started',
	deleted: 'Deleted',
	failed: 'Failed',
	more: 'Load more runs',
	probes: 'Scans of the raw data',
	noProbe: 'No scan has read the raw data yet.',
	scan: 'Scan',
	ended: 'Ended',
	changed: 'Changed',
	same: 'Same',
	notSeen: 'Not seen',
	close: 'Close',
	closeTitle: 'Back to the jobs of the run',
	following: 'Following',
	loadAll: 'Load all'
};

/** The record of a node in the dataset pane. */
export const NODE_RECORD = {
	notYet: 'Not yet',
	notYetTitle: 'The next run creates this node',
	noData: 'No data',
	noDataTitle: 'An intermediate node: a run removed its data',
	close: 'Close the record of the node',
	exploreTables: 'Explore tables',
	exploreTablesTitle: 'The feature tables of this node in the explorer, in a window of the browser',
	exploreTable: 'Explore table',
	exploreTableTitle: 'This table in the explorer, in a window of the browser: filters, plots, the plate',
	openIn: 'Open in',
	delete: 'Delete…',
	lineage: 'Lineage',
	attributes: 'Attributes',
	parameters: 'Parameters',
	step: 'Step',
	scan: 'Scan',
	run: 'Run',
	probe: 'Scan',
	task: 'Task',
	madeFrom: 'Made from',
	takenBy: 'Taken by',
	value: 'Value',
	hash: 'Hash'
};

// The demo projects of the list on the home page and in the dialog of a new project.
export const DEMOS = {
	heading: 'Try a demo project',
	ownData: 'Or start from your own data',
	show: 'Demo projects…',
	hide: 'Hide the demo projects',
	loading: 'Loading the demo projects…',
	failed: 'The list of the demo projects did not load.',
	create: 'Create',
	creating: 'Creating…',
	createLabel: (title) => `Create ${title}`,
	uses: (packages) => `Uses the task packages ${packages.join(' and ')}`,
	missing: (packages) =>
		`Needs ${packages.join(' and ')}: install with pixi install ${packages.map((one) => `-e ${one}`).join(' ')}`
};

// The words of the Tasks page: the task packages of the application.

/** The state of the environment of a task package, by the key of the server. */
export const PACKAGE_STATES = {
	ok: { tone: 'ok', text: 'Ready', title: 'Its environment has every command of the package.' },
	broken: { tone: 'refuse', text: 'Command missing', title: 'Its environment lacks a command of the package.' },
	missing: { tone: 'refuse', text: 'No environment', title: 'No environment of this machine holds the package.' },
	unknown: { tone: '', text: 'Unknown', title: 'The application has not read its environment.' }
};

/** The Tasks page, its list of packages, one package, and the parts that add one. */
export const TASKS = {
	title: 'Tasks',
	subtitle: 'Task packages, for every project',
	loading: 'Loading the task packages…',
	listLabel: 'Task packages',
	registered: 'Registered',
	noneRegistered: 'No task package is registered.',
	ready: 'Its environment is ready',
	found: 'Found, not registered',
	foundTitle: 'A command of an environment of this machine that prints the manifest of a task package',
	ownEnvironment: 'Own environment',
	defaultEnvironment: 'Default environment',
	missing: 'Named by a workflow, not registered',
	missingTitle: 'A workflow names a task of this package, and no such package is registered',
	usedIn: 'Used in',
	add: 'Add',
	registerLink: 'Register by a command or a manifest',
	installLink: 'Install a task package',
	reload: 'Reload environments',
	reloadTitle: 'Read again which environment each package has, after an install in a terminal',
	register: 'Register',
	noPackage: (name, version) => `No task package ${name}${version ? ` ${version}` : ''} is registered.`,
	noPackageUsers: 'Projects that name it:',
	noPackageRefused: 'A run of such a project is refused until the package is registered.',
	registerOne: 'Register a task package',
	// One package.
	unregister: 'Unregister…',
	unregisterTitle: 'Remove the package from the application. Its environment stays as it is.',
	unregisterIt: 'Unregister',
	cancel: 'Cancel',
	readAgain: 'Read manifest again',
	readAgainTitle: (command) => `Run “${command} manifest” in the environment, and register what it prints`,
	environment: 'Environment',
	commands: (count) => (count === 1 ? 'Command' : 'Commands'),
	usedBy: 'Used by',
	noProject: 'No project',
	tasks: (count) => `${count} ${count === 1 ? 'task' : 'tasks'}`,
	find: 'Find a task',
	readingManifest: 'Loading the manifest…',
	scanTask: 'Scan task',
	scanTaskTitle: 'A scan task reads raw data: a workflow starts with one',
	parameters: 'Parameters',
	oneJob: 'One job needs',
	otherOutputs: 'The task can create nodes that its manifest does not name.',
	noMatch: (text) => `No task matches “${text}”.`,
	// Register.
	registerIntro:
		'The application reads the manifest of the package: its tasks, what each one takes and what it creates. It installs nothing: the tasks run in an environment that exists already.',
	howInstall: 'How a package gets an environment',
	fromCommand: 'From a command',
	fromCommandHelp: 'A command of an environment that prints the manifest with',
	fromCommandWhere: 'The application looks in the default environment, then in the one of each package.',
	commandLabel: 'The command of the package',
	foundHere: 'Found here:',
	fromManifest: 'From a manifest',
	fromManifestHelp: 'The JSON of a manifest. The command of each task must be a command of the environment of the package.',
	manifestLabel: 'The JSON of a manifest',
	registerManifest: 'Register the manifest',
	notJson: (message) => `The manifest is not JSON: ${message}`,
	// Install.
	installIntro:
		'The application installs nothing. The tasks of a package run in an environment that exists before the application starts; the application only reads where it is.',
	reloadNow: 'Reload now',
	restart: 'Start the application again.',
	seesNow: 'What the application sees now',
	doesNotExist: 'Does not exist',
	notRegistered: 'Not registered'
};

/** The panel of the activity, on the bar of every page. */
export const ACTIVITY = {
	label: 'Activity',
	running: (count) => `${count} running`,
	now: 'Now',
	nothing: 'Nothing is running.',
	recent: 'Recent runs',
	done: (done, failed) => `${done} done${failed ? ` · ${failed} failed` : ''}`
};

/** The notices above a page: a run that failed, and the last error of a request. */
export const NOTICES = {
	inRun: (number) => `in run ${number}`,
	openRun: 'Open the run',
	dismiss: 'Dismiss'
};

/** A dialog above the page. */
export const DIALOG = { close: 'Close' };

/** The page of an error. */
export const ERROR_PAGE = {
	notFound: 'No such page',
	failed: 'The page failed',
	toProjects: 'Go to the projects'
};

/** The list of the projects, the home of the application. */
export const PROJECTS = {
	title: 'Projects',
	filter: 'Filter',
	filterLabel: 'Filter the projects',
	orderLabel: 'The order of the projects',
	recent: 'Opened last',
	byTitle: 'By title',
	add: '+ New project',
	start: 'Start with a project',
	startHelp: 'A project is one dataset on the disk, the workflow that makes it, and the runs of that workflow.',
	ownDataHelp: 'A title, a folder for the dataset, and a workflow.',
	loading: 'Loading…',
	openRun: 'Open the run',
	noData: (count) => `${count} with no data`,
	noDataTitle: 'Intermediate nodes: a run removed their data',
	notRegistered: (name, version) => `${name} ${version} is not registered`,
	notRegisteredTitle: 'The workflow names a task package that is not registered',
	folderTitle: 'The folder of the dataset',
	removeAsk: 'Remove the project? Its folder stays as it is.',
	removeIt: 'Remove',
	cancel: 'Cancel',
	edit: 'Edit',
	editTitle: 'The title and the description',
	duplicate: 'Duplicate',
	duplicateTitle: 'A new project that starts from the workflow of this one',
	export: 'Export',
	exportTitle: 'The project as a file: its title, its description and its workflow',
	remove: 'Remove…',
	removeTitle: 'Remove the project from the application: its workflow and its runs. The folder of the dataset stays as it is.',
	noMatch: (text) => `No project matches “${text}”.`
};

/** The state of a run, by the key of the server; `failed` is a run that ended with an
 * error. A chip says `label`, in the colour of `tone`. */
export const RUN_STATES = {
	active: { label: 'Running', tone: 'accent' },
	complete: { label: 'Complete', tone: 'ok' },
	incomplete: { label: 'Incomplete', tone: 'warn' },
	stopped: { label: 'Stopped', tone: 'refuse' },
	failed: { label: 'Failed', tone: 'refuse' }
};

/** The key of the state of a run in `RUN_STATES`: a run with an error failed. */
export const runStateOf = (run) => (run?.error || run?.error_kind ? 'failed' : (run?.state ?? 'active'));

/** The word of the state of a run: "Complete". */
export const runStateLabel = (run) => RUN_STATES[runStateOf(run)]?.label ?? run?.state ?? '';

/** What changes a dataset now, as the server says it ("a sync"), as a chip: "A sync…". */
export const busyLabel = (what) => (what ? `${what[0].toUpperCase()}${what.slice(1)}…` : '');

/** The words of a task package in a line or a sentence, for `lib/tasks/packages.js`. */
export const PACKAGE_WORDS = {
	source: {
		version: 'An environment of its own, for this version',
		package: 'An environment of its own',
		default: 'The default environment, with the harness and the system tasks'
	},
	task: ['task', 'tasks'],
	scanTask: ['scan task', 'scan tasks'],
	project: ['project', 'projects'],
	usedBy: 'used by',
	notUsed: 'not used',
	cpu: ['CPU', 'CPUs'],
	memory: (mb) => `${mb} MB of memory`,
	gpu: 'a GPU',
	forgets: 'The application forgets the manifest of this package.',
	stays: 'Its environment stays as it is, and so do the nodes that its tasks created.',
	users: (count) =>
		`${count} ${count === 1 ? 'project uses' : 'projects use'} it. The next run of such a project is refused until the package is registered again.`
};

/** The buttons that many parts of the page share. */
export const ACTIONS = {
	cancel: 'Cancel',
	remove: 'Remove',
	rename: 'Rename',
	apply: 'Apply',
	edit: 'Edit',
	export: 'Export'
};

/** The editor of a condition: a filter of the nodes of a selection. */
export const CONDITION = {
	asJson: 'Edit as JSON',
	removeCondition: 'Remove the condition',
	removeGroup: 'Remove the group',
	all: 'All of',
	any: 'Any of',
	not: 'Not',
	negate: 'Negate',
	removeNot: 'Remove not',
	removeNotTitle: 'Keep the condition, without the not',
	filter: 'Filter'
};

/** The editors of a step and of a scan, the parts that P9 did not reach. */
export const STEP = {
	showInDataset: 'Show in the dataset',
	showNode: 'Show the node in the dataset',
	removeRelation: 'Remove the relation',
	relationStart: 'The node that the first relation starts from',
	perJob: 'A value of each job',
	maybe: 'Maybe: the task says which nodes when it runs',
	scanMark: 'A scan',
	newCount: (count) => `${count} new`,
	changedCount: (count) => `${count} changed`,
	sameCount: (count) => `${count} same`,
	missingCount: (count) => `${count} missing`,
	missingTitle: 'Nodes of the last scan that this one did not find',
	removeSource: 'Remove the source',
	removeFilter: 'Remove the filter',
	closeFilter: 'Close the filter'
};

/** The workflow that a run used, beside the workflow of now. */
export const RUN_WORKFLOW = {
	title: 'Workflow of this run',
	exportTitle: 'The workflow of the run as a file',
	showIt: 'Show it in the editor',
	notInRun: 'Not in the run',
	notNow: 'In the run, not in the workflow now'
};

/** The parts of the runs and the record of a node that P11 did not reach. */
export const RUN_EXTRA = {
	nodeRun: (number) => `Run ${number} · log of its job`,
	nodeRunTitle: 'The run, and the log of the job',
	job: (id) => `Job ${id}…`,
	showNodes: 'Show these nodes in the dataset'
};

/** The rails of a folded pane. */
export const RAILS = {
	workflow: 'Workflow',
	workflowTitle: 'Show the outline of the workflow',
	dataset: 'Dataset',
	datasetTitle: 'Show the dataset'
};

/** The window of the viewer. */
export const VIEW = {
	viewer: 'Viewer',
	table: (name) => `Table ${name}`,
	label: (name) => `Label ${name}`,
	notFound: ': not found by the viewer',
	hint: 'Drag to move · wheel to zoom',
	again: 'Load again',
	againTitle: 'Ask where the files are again, and load the viewer again'
};

/** The foot of the two side panes: a count, and what the mark of the next run means
 * ("7 steps · runs next · 3", "110 nodes · made again · 47"). */
export const FOOT = {
	steps: (count) => `${count} ${count === 1 ? 'step' : 'steps'}`,
	runsNext: 'runs next',
	runsNextTitle: 'The steps that have jobs in the next run',
	madeAgain: 'made again',
	madeAgainTitle: 'The nodes that the next run deletes and creates again'
};

/** The workflow in the centre (board T1): the title of the outline that opens it, its
 * strip of facts, and the plan of the next run with the time of its jobs, which the
 * Run button says too. */
export const WORKFLOW_VIEW = {
	open: 'Show the workflow: its graph and the plan of the next run',
	facts: 'The workflow in a few facts',
	lastRun: 'Last run',
	jobs: (count) => `${count} ${count === 1 ? 'job' : 'jobs'}`,
	since: (number) => `Since run ${number}`,
	changes: (count) => `${count} ${count === 1 ? 'change' : 'changes'}`,
	sinceTitle: 'Show the run, with what changed in the workflow since',
	plan: 'Plan of the next run',
	about: (time) => `about ${time}`,
	timeTitle: 'From the times of the jobs of the last run',
	countTitle: 'Show the plan of the next run',
	during: (number) => `Run ${number} is active: the plan is of the run after it.`,
	duringTitle: 'The server computes this plan on records that the run still changes.'
};

/** A run in the centre (boards G and T4): its strip of counts, its graph, its jobs and
 * the log of one job; and the status line of the runs at the bottom of the workspace,
 * which takes the place of the drawer. */
export const RUN_VIEW = {
	facts: 'The run in a few facts',
	since: (count, number) => `${count} ${count === 1 ? 'change' : 'changes'} since run ${number}`,
	sinceTitle: 'What changed in the workflow between the run before and this one',
	graph: 'The progress of the run on the steps',
	steps: 'Steps',
	workflow: 'Workflow',
	openStep: 'Open the step',
	showInput: 'Show the input node',
	status: 'The runs of the project',
	of: (done, total) => `${done} of ${total}`,
	ofTitle: 'The jobs of the run that ended, of all its jobs',
	showRun: 'Show the run in the centre',
	historyTitle: 'Every run of the project, and the scans of the raw data',
	lastRunTitle: 'The last run that ended',
	running: 'running',
	runningTitle: 'The steps that have jobs in the run that goes on',
	noJobs: 'The run started no job.',
	moreJobs: (count) => `… and ${count} more jobs.`,
	showStepTitle: 'show the step in the editor',
	showNodeTitle: 'show the node in the dataset',
	noLog: 'No job is selected. A job of a run, or the run of a node, shows its log here.',
	unreadable: (reason) => `The log of this job cannot be read: ${reason}`,
	cut: (bytes) => `… the first ${bytes} bytes are not shown.`,
	silent: 'The task printed nothing.',
	deleted: (count) => `${count} nodes deleted`,
	frameworkFailed: 'A system task or the runner failed: no job of the run is to blame, and a new run goes on from here.',
	applicationFailed: 'The application failed or stopped during the run.',
	stopped: 'Stopped by the user. The next run applies the jobs that ended, and goes on.',
	incomplete: 'A second run of the same workflow can change the dataset: it creates the failed jobs again.'
};

/** The status line of the runs (step 4b): a run that another started, and what the
 * polite status region says. */
export const RUN_STATUS = {
	otherTitle: (number) => `Show run ${number} in the centre`,
	startedBy: (name) => `${name}, an agent, started this run`,
	started: (number, name) => (name ? `${name} started run ${number}` : `Run ${number} started`)
};

/** The failed jobs of a run in groups by their error message (step 4b). */
export const FAILURES = {
	count: (count) => `${count} ${STATES.failed.word}`,
	noMessage: 'No error message'
};

/** The history in the centre (boards O and T7): the runs and the saved versions of
 * the workflow in one list, each against the workflow of now, and the scans of the
 * raw data under it. */
export const HISTORY = {
	runs: (count) => `${count} ${count === 1 ? 'run' : 'runs'}`,
	versions: (count) => `${count} ${count === 1 ? 'version' : 'versions'}`,
	list: 'Runs and versions',
	filter: 'Show the runs, the versions, or both',
	filters: { all: 'All', runs: 'Runs', versions: 'Versions' },
	what: 'What',
	by: 'By',
	against: 'Against now',
	againstTitle: 'The changes between the workflow of this row and the workflow of now',
	run: 'Run',
	version: 'Version',
	same: 'same',
	changes: (count) => `${count} ${count === 1 ? 'change' : 'changes'}`,
	openRun: 'Show the run in the centre',
	openVersion: 'Show what changed since this version',
	openChanges: 'Show the changes between this row and the workflow of now',
	more: 'More runs',
	empty: 'No run and no saved version yet. The Run button on the bar starts a run.',
	scans: 'Scans',
	workflow: 'Workflow',
	workflowTitle: 'Show the workflow: its graph and the plan of the next run',
	today: 'today',
	yesterday: 'yesterday',
	showScan: 'Show the scan in the editor',
	probeStates: { submitted: 'submitted', running: 'running', done: 'done', failed: 'failed' }
};

/** The changes between two workflows in the centre (boards P and T8): the two sides,
 * the graph with its marks, the list of what changed, and the cost of a restore. */
export const CHANGES = {
	title: 'Changes',
	count: (count) => (count ? `${count} ${count === 1 ? 'change' : 'changes'}` : 'the same'),
	from: 'From',
	to: 'To',
	now: 'Now',
	nowLong: 'the workflow of now',
	export: 'Export',
	exportTitle: 'The workflow of this side as a file',
	history: 'History',
	historyTitle: 'Every run and every saved version',
	graph: 'Where the changes are, on the steps',
	marks: { changed: 'changed', added: 'added', same: 'same', removed: 'removed' },
	changedCount: (count) => `changed · ${count}`,
	legendMarked: 'changed · added',
	legendRemoved: (count) => `removed · ${count}`,
	removedTitle: 'Steps of the first side that the second one does not hold: the graph does not draw them',
	what: 'What changed',
	step: 'Step',
	part: 'What',
	kinds: { scan: 'scan', step: 'step', filter: 'filter', source: 'source' },
	none: '–',
	after: (name) => `after ${name}`,
	first: 'first',
	same: 'The two workflows say the same.',
	unknown: 'This side is not a run or a version of the project.',
	reading: 'Reading…',
	restoreOf: (side) => `Restore ${side}`,
	restore: (side) => `Restore the workflow of ${side}`,
	restoreTitle: 'This workflow takes the place of the workflow of now, as one change that undo takes back.',
	restoreHeld: 'Take theirs or keep yours first.',
	back: (name) => `${name} back`,
	again: (count) => `${count} made again`,
	deletes: (count) => `deletes ${count}`,
	nothing: 'nothing to run',
	showPlan: 'Show the plan',
	hidePlan: 'Hide the plan',
	planTitle: 'What the next run does after the restore, for each step',
	refused: (who) =>
		`${who ?? 'Someone else'} wrote the workflow just before: nothing was restored. The page shows the workflow of now.`,
	restored: 'Restored. Undo brings the workflow of before back.'
};

// A node in the centre (boards H, L, T5 and T6): the strip of its facts, its
// preview, what made it and its runs.
export const NODE_VIEW = {
	facts: 'The facts of the node',
	path: 'Path',
	copyPath: 'Copy',
	copied: 'Copied',
	copyPathTitle: 'Copy the whole path of the node, on the machine that runs the tasks',
	kind: 'Kind',
	madeBy: 'Made by',
	exists: 'exists',
	existsTitle: 'The node exists, with its data.',
	kindOf: (type, parent) => (parent ? `${type} of ${/^[aeiou]/.test(parent) ? 'an' : 'a'} ${parent}` : type),
	nobody: 'nothing in the workflow',
	openStep: 'Open the step',
	openScan: 'Open the scan',
	log: 'Log',
	logTitle: 'The run, and the log of the job that made the node',
	parameter: 'Parameter',
	input: 'Input',
	nextRun: 'Next run',
	notStarted: 'not started',
	runs: 'Runs',
	run: 'Run',
	when: 'When',
	state: 'State',
	viewer: 'Open in the viewer',
	viewerTitle: 'A viewer in a small window of the browser: one plane, with pan and zoom',
	viewerTableTitle: 'The image of the table in a small window of the browser, with the regions of a ROI table over it',
	napari: 'Open in napari',
	napariTitle: 'napari, as a program on this machine',
	napariOpened: 'napari opens on this machine: it can take a few seconds.',
	exploreTable: 'Explore the table',
	exploreTables: 'Explore the tables',
	more: 'More of the record',
	coming: (ready) =>
		`This node does not exist yet. The next run creates it${ready ? '' : ', after the job that its job waits for'}.`,
	noNode: 'Select a node of the dataset: its record shows here.'
};

// The small picture of a node, and the first rows of a table: the preview of a node
// in the centre, and of an output in the step editor.
export const PREVIEW = {
	title: 'Preview',
	reading: 'Reading…',
	coarsest: 'coarsest level',
	channel: (name) => name || 'channel 1',
	size: (plane, full) =>
		plane.width === full.width && plane.height === full.height
			? `${plane.width} × ${plane.height} px`
			: `${plane.width} × ${plane.height} of ${full.width} × ${full.height} px`,
	large: (plane) =>
		`No preview: the coarsest level of this image is ${plane.width} × ${plane.height} px, too large to read in the page. The viewer shows it.`,
	failed: (reason) => `No preview: ${reason}`,
	views: 'What the picture shows',
	labels: 'Labels',
	imageOnly: 'Image only',
	alone: 'The label alone: the page did not find its image.',
	rows: (shown, rows) => `${shown} of ${rows} ${rows === 1 ? 'row' : 'rows'}`,
	columns: (shown, columns) => `${shown} of ${columns} ${columns === 1 ? 'column' : 'columns'}`,
	tableFacts: (rows, columns, format, size) =>
		[`${rows} ${rows === 1 ? 'row' : 'rows'}`, `${columns} ${columns === 1 ? 'column' : 'columns'}`, format, size]
			.filter(Boolean)
			.join(' · '),
	chooseColumns: 'Columns',
	chooseColumnsLabel: 'The columns in view',
	firstRows: (shown) => `the first ${shown} ${shown === 1 ? 'row' : 'rows'}`,
	firstFacts: (shown, columns, format, size) =>
		[`the first ${shown} ${shown === 1 ? 'row' : 'rows'}`, `${columns} ${columns === 1 ? 'column' : 'columns'}`, format, size]
			.filter(Boolean)
			.join(' · '),
	format: (format) => `No preview: the page reads tables in AnnData, in Parquet and in CSV, and this one is in ${format}.`,
	noColumns: 'the file names no column',
	longLine: (size) => `the first line of the file does not end in its first ${size}`,
	longRow: (size) => `the first row of the file does not end in its first ${size}`,
	answered: (status, file) => `the data service answered ${status} for ${file}`,
	formats: { parquet: 'Parquet', anndata: 'AnnData', anndata_v1: 'AnnData', csv: 'CSV', json: 'JSON' },
	noFormat: 'no known format',
	pictureLabel: 'One plane of the coarsest level of the image',
	objectsLabel: 'The objects of the label, over the image'
};

// Why the next run has the jobs of a step (the column "Why" of the plan, boards F and
// T1), and the parameters of a node then and now (boards H and T5), from the reasons
// of the server: each job of the next run against the job that made its nodes.
export const REASONS = {
	why: 'Why',
	whyTitle: 'Why the next run has the jobs of the step: what differs from the jobs that made their nodes',
	changed: (name) => `${name} changed`,
	task: 'task',
	values: (before, now) => `${before} → ${now}`,
	none: '–',
	after: (names) => `after ${names.join(', ')}`,
	afterTitle: (input) => `The steps named make the input ${input} again in this run`,
	other: (input) => `The input ${input} is another node`,
	newTitle: 'No node of the task on this input exists: the job never ran, or its nodes were deleted.',
	again: 'its data is needed again',
	againTitle: 'Its job ran, and removed the data of an intermediate node that a later job needs.',
	hash: 'changed',
	hashTitle: 'Its job differs from the job that made its nodes only in how the hash of a job is computed.',
	jobs: (count) => `${count} ${count === 1 ? 'job' : 'jobs'}`,
	more: (count) => `+ ${count} more`,
	moreTitle: 'Show every reason of the step',
	less: 'fewer',
	lessTitle: 'Show the first reasons only',
	left: (count) => `${count} more that the server does not list`,
	changedRow: 'changed',
	now: 'Now',
	nowTitle: 'The parameters of the job of this node as the workflow has them now, with the defaults of the task'
};

// The step editor says its runs (boards M, Q, T2 and T3): the strip of its facts, the
// value that a run used beside a parameter that differs, the description of a
// parameter and of the task as a tooltip, and an example output.
export const STEP_RUNS = {
	facts: 'The step in a few facts',
	lastRun: 'Last run',
	nextRun: 'Next run',
	now: 'Now',
	edits: 'Edits',
	inputs: 'Inputs',
	outputs: 'Outputs',
	jobs: (count) => `${count} ${count === 1 ? 'job' : 'jobs'}`,
	of: (done, total) => `${done} of ${total}`,
	failed: (count) => `${count} failed`,
	nothing: 'nothing to run',
	lastTitle: 'Show the run, with the jobs of this step',
	before: (number) => `before run ${number}`,
	beforeTitle: 'The page holds the newest runs only: the last run of this step is older.',
	nextTitle: 'Show the workflow, with the plan of the next run',
	timeTitle: 'From the times of the jobs of this step in the last run',
	nextRunWord: 'next run',
	editsTitle: (number) => `Your edits apply to the next run. Run ${number} keeps the values it started with.`,
	used: (number, value) => `Run ${number} used ${value}`,
	uses: (number, value) => `Run ${number} · uses ${value}`,
	theDefault: 'the default',
	usedTitle: 'The value in the workflow of the run, as written',
	about: (name) => `About ${name}`,
	example: 'Example output',
	exampleNone: 'No output of this step exists yet: a run makes one.',
	another: (type) => `Another ${type === 'table' ? 'table' : 'image'}`,
	showNode: 'Show the node in the centre'
};

// A comparison of two results in the centre (boards R and T9), the line of the ones
// that wait in the status line, and the table of the comparisons in the history
// (boards O and T7).
export const COMPARISON = {
	title: 'Comparisons',
	allTitle: 'Every comparison of the project, in the history',
	waiting: 'waiting',
	waitingTitle: 'Waiting for the choice of a person',
	kept: (letter) => `${letter} kept`,
	keptTitle: (letter) => `A person kept ${letter}: the choice is final`,
	together: 'views move together',
	togetherTitle: 'Drag to move, wheel to zoom: the two views move together.',
	differs: 'Differs',
	differsTitle: 'The parameters that differ between the workflows of the runs that made A and B',
	step: 'Step',
	parameter: 'Parameter',
	nothingElse: 'nothing else',
	more: (count) => `${count} more ${count === 1 ? 'change' : 'changes'}`,
	same: 'The same parameters',
	sameRun: (run) => `Both made in ${run}`,
	noRun: (letters) => `${letters.join(' and ')}: made by no run`,
	noRunTitle: 'A label that no run of the workflow made, as one that a person brought: no parameter to compare',
	reading: 'Reading the runs…',
	unread: (letters) => `${letters.join(' and ')}: the page could not read the workflow of its run`,
	changes: 'Changes',
	changesTitle: 'Show the changes between the workflows of the two runs',
	runTitle: 'Show the run that made this side',
	sideTitle: (letter) => `${letter} of the comparison in the centre`,
	missing: (id) => `No comparison ${id}`,
	loading: 'Loading the comparison…',
	// The status line.
	waits: 'waiting for your choice',
	waitsMany: (count) => `${count} comparisons waiting for your choice`,
	openTitle: 'Show the comparison in the centre',
	openManyTitle: 'Show the comparisons in the history',
	asks: (agent, question) => (agent ? `${agent} asks: ${question}` : `A comparison waits: ${question}`),
	newMany: (count) => `${count} new comparisons wait for your choice`,
	// The table of the history.
	comparison: 'Comparison',
	by: 'By',
	state: 'State',
	none: 'No comparison yet.',
	fresh: 'New comparison',
	freshTitle: 'Two labels of one image side by side: you keep the better one',
	cancel: 'Cancel',
	openRow: 'Show the comparison in the centre'
};

// All the runs of a node in the centre (boards H, L, T5 and T6): the run of each job
// of its step on its primary node, and a step that was renamed since.
export const NODE_RUNS = {
	runTitle: 'Show the run in the centre',
	madeTitle: 'The run whose job made the node',
	stateTitle: 'The state of the job of this node in the run',
	done: '✓',
	gone: (step) => `Step ${step} · not in the workflow now`,
	goneTitle: 'The workflow has no step of this id now: it was renamed or removed. Its runs under a new id are not listed.',
	before: (step) => `Earlier, as ${step}:`,
	between: ' · ',
	beforeTitle: 'The runs of the same task on the same node under another id, most likely the step before a rename'
};

/** An agent in the page (step A1 of the plan of the centre pane, boards S and T10):
 * its mark, and the button of the top bar with what it does now and what it did. */
export const AGENT = {
	// Who made a thing: an agent has its mark; a person is "you".
	you: 'you',
	youTitle: 'You, or a person in another window, made it.',
	// The button, and the list that it opens.
	buttonTitle: (name) => `What ${name} does now, and what it did in this project`,
	waits: 'waits for your choice',
	goesOn: (number) => `run ${number} goes on`,
	now: 'now',
	actions: (count) => `${count} ${count === 1 ? 'action' : 'actions'}`,
	listLabel: (name) => `What ${name} did`,
	historyTitle: 'Show the history: the runs, the versions and the comparisons',
	runTitle: 'Show the run in the centre',
	changesTitle: 'Show the changes from this version to the workflow of now',
	comparisonTitle: 'Show the comparison in the centre'
};

/** A node that a run of an agent made (step A5 of the plan of the centre pane, boards
 * S and T10): the mark of the agent beside it in the tree, and the run in its view. */
export const NODE_AUTHOR = {
	startedBy: 'started by',
	madeByRunOf: 'made by a run of',
	madeTitle: (name) => `${name}, an agent, started the run that made this node`
};

// A step that an agent changed (step A2 of the plan of the centre pane, boards S and
// T10): its mark in the list of the steps, the notice of the step editor and of the
// workflow view, and the mark of an output that a run of an agent made.
export const AGENT_CHANGED = {
	changedIt: (name) => `${name} changed it`,
	addedIt: (name) => `${name} added it`,
	workflow: (time) => (time ? `changed the workflow at ${time}` : 'changed the workflow'),
	see: 'See the changes',
	seeTitle: 'Show the changes from the workflow before the write to the workflow of now',
	back: 'Take it back',
	backTitle: 'The values of before for this step, as one change that undo takes back',
	backHeld: 'Take theirs or keep yours first.',
	seen: 'Seen',
	seenTitle: 'Remove this notice and the mark',
	refused: (who) => `${who ?? 'Someone else'} wrote the workflow just before: nothing was taken back.`,
	side: (name, time) => `the workflow before ${name}${time ? ` · ${time}` : ''}`,
	run: (number) => `run ${number}`,
	runTitle: (name, number) => `${name} started run ${number}, which made these nodes: show the run`
};

// "Hands off" (step A6 of the plan of the centre pane, boards S and T10): the switch
// at the foot of the list of the button of the agent, and what the button says while
// it is on. `name`: the name of the agent that the page knows, or none.
export const HANDS_OFF = {
	label: 'Hands off',
	what: (name) => `${name || 'An agent'} may read, not change or run`,
	title: 'While it is on, the server refuses the writes and the runs of an agent in this project, and tells it why. A run that goes on is not stopped.',
	button: 'hands off',
	buttonTitle: (name) => `Hands off: ${name || 'an agent'} may read, not change or run`,
	on: (name) => `Hands off is on: ${name || 'an agent'} may read, not change or run`,
	off: (name) => `Hands off is off: ${name || 'an agent'} may change and run again`
};

// An agent changed the title or the description of the project (step 5 of
// docs/follow-ups-plan.md): its line in the list of the button of the agent.
// `changed`: what the server says changed, 'title', 'description', or the two.
export const AGENT_PROJECT = {
	title: 'changed the title of the project',
	description: 'changed the description of the project',
	both: 'changed the title and the description of the project'
};
