// The dataset on the page, and what the server tells about it while it changes.
//
// The server sends typed events on one websocket for each dataset: the runs and the
// jobs that changed, as records, which the page puts in place; and ``refresh`` when
// the nodes, the probes or anything else changed, for which the page reads again what
// the server holds. ``resync`` is a refresh too: the page missed events.
//
// A message also says the last write of the workflow (``workflow``) and what an agent
// did (``activity``). The page follows a write that is not its own, see
// ``workflow.svelte.js``, and says what the agent did in the button of the agent of
// ``lib/agent``. A write of an agent never moves the centre: the steps that it
// changed get a mark (``agentWrites``), and a step that it removed from the centre
// gives its place to the workflow, whose view says so.
//
// The page reads the comparisons that wait for the person when a message says that
// one was opened, and on each refresh: one can be chosen in another window. The
// panel of the versions, when it is open, reads its list again on each refresh: a
// version that was saved and a run that started are news of the dataset.
//
// During a run each job that it applies asks for a refresh: the page reads again at
// most every few seconds then, and reads the preview only when the centre shows the
// plan (step S4 of the plan of the centre pane, see ``refreshes.js``). The other
// views get the preview when the run ends, or when the centre comes to the plan.
import { api, events, readWorkflow } from '../api.js';
import { page, path, fail } from './page.svelte.js';
import { catalog } from './catalog.svelte.js';
import { data } from './data.svelte.js';
import { flow, load, clear, flush, readPreview, skipPreview, readWhenDue, follow, marked } from './workflow.svelte.js';
import { selection, select, inCentre } from './selection.svelte.js';
import { shownStep } from './agentChanges.js';
import { record, forget, readKept, lastWrite } from '../agent/activity.svelte.js';
import { heard, forgetHandsOff } from '../agent/handsOff.svelte.js';
import { heardColours, forgetColours } from './colours.svelte.js';
import { forgetVersions, versionsChanged, readComparisons } from '../versions/store.svelte.js';
import { history, putRun, putJob, newestRuns, noRun, readRunAgain } from './runs.svelte.js';
import { refreshAt, readsPreview } from './refreshes.js';

let stopEvents = null;
let refreshTimer = null;
let refreshDue = null; // the time of the read again that waits, or null
let refreshing = 0; // the reads again on their way
let refreshed = -Infinity; // the time at which the last one ended
// The page enters one dataset at a time. An answer that comes after the page went
// on to another dataset belongs to an earlier entry, and is dropped: without this,
// the workflow of one dataset can land in the page of another, and be saved there.
let entry = 0;
// The save of the draft of the dataset that the page left.
let left = Promise.resolve();
// The news of the workflow and of an agent are read one message after the other: the
// button of the agent lists them in the order of the server.
let news = Promise.resolve();

/** What every page reads at its start: the projects and the task packages. */
export async function start() {
	try {
		[catalog.datasets, catalog.packages] = await Promise.all([
			api.get('/datasets'),
			api.get('/packages')
		]);
	} catch (error) {
		fail(error);
	}
	page.ready = true;
}

/** Leave the dataset on the page: its draft goes to the server, and the page is empty. */
export function leave() {
	entry++;
	stopEvents?.();
	stopEvents = null;
	clearTimeout(refreshTimer);
	refreshDue = null;
	const saved = flush();
	left = left.then(() => saved);
	clear();
	forget();
	forgetHandsOff();
	forgetColours();
	forgetVersions();
	noRun();
	history.runs = [];
	history.more = false;
	data.nodes = [];
	data.probes = [];
	page.name = null;
	page.busy = null;
}

/**
 * Put a dataset on the page. True when the page holds it; false when the server has
 * no such dataset, or when the page went on to another one in the meantime.
 */
export async function enter(name) {
	leave();
	page.missing = null;
	if (!name) return false;
	const mine = entry;
	// The draft of the dataset before is on the server first: it can be this dataset.
	await left;
	if (mine !== entry) return false;
	let found;
	try {
		found = await readWorkflow(name);
	} catch (error) {
		if (mine !== entry) return false;
		if (error.status === 404) page.missing = name;
		else fail(error);
		return false;
	}
	if (mine !== entry) return false;
	page.name = name;
	load(found.workflow, found.revision);
	readWhenDue(needsPreview);
	// The list of the projects shows the one that the user opened last first.
	api.post(`/datasets/${encodeURIComponent(name)}/open`).catch(() => {});
	// What the agents did in the project before: the button of the agent lists it with
	// the runs, after the refresh. The last write of the workflow is in the first
	// message of the events.
	readKept();
	await refresh();
	if (mine !== entry) return false;
	stopEvents = events(name, (message) => {
		lastWrite(message.workflow);
		receive(message);
	});
	return true;
}

/** One message of the server: put each record in place, or read again. */
export function receive(message) {
	if (!page.name) return;
	page.busy = message.busy ?? null;
	heard(message.hands_off);
	heardColours(message.colours);
	for (const summary of message.runs || []) putRun(summary);
	for (const job of message.jobs || []) putJob(job);
	if (message.workflow || message.activity?.length) told(message);
	if (message.comparisons?.length) readComparisons();
	if (message.refresh || message.resync) refreshSoon();
}

/** The preview of the dataset as it is now is on the page: see `refreshes.js`. */
const needsPreview = () => readsPreview({ busy: page.busy, centre: inCentre().kind, held: Boolean(flow.preview) });

/** A message asks to read again: soon, and during a run not more than every few seconds. */
function refreshSoon() {
	const now = Date.now();
	const at = refreshAt({ now, busy: page.busy, pending: refreshDue, last: refreshing ? now : refreshed });
	if (at === refreshDue) return;
	clearTimeout(refreshTimer);
	refreshDue = at;
	refreshTimer = setTimeout(() => {
		refreshDue = null;
		refresh();
	}, at - now);
}

/** The workflow was written, or an agent did something: the page follows the write
 * when it is not its own, and then says what the agent did. */
function told(message) {
	const mine = entry;
	news = news
		.then(async () => {
			if (mine !== entry) return;
			const written = message.workflow;
			const shown = keepCentre(written);
			const change = written ? await follow(written) : null;
			if (mine !== entry) return;
			if (marked(change, written, shown) === 'removed' && inCentre().kind === 'step') select({ show: 'workflow' }, { replace: true });
			record(message.activity || [], change);
		})
		.catch((error) => {
			if (mine === entry) fail(error);
		});
}

/**
 * The step or the scan in the step editor, before the page follows a write: null when
 * the centre shows another view. With no step in the address the editor shows the
 * first one: before a write of an agent the address names it, so that a step that
 * the agent adds before it does not take its place.
 */
function keepCentre(news) {
	if (!news || !flow.draft || inCentre().kind !== 'step') return null;
	const shown = shownStep(flow.draft, selection.step);
	if (shown && !selection.step && news.author?.kind === 'agent' && news.revision !== flow.revision) select({ step: shown }, { replace: true });
	return shown;
}

/** Read again what the server holds for the dataset. */
export async function refresh() {
	if (!page.name) return;
	const name = page.name;
	const mine = entry;
	const gone = () => mine !== entry || name !== page.name;
	refreshing++;
	try {
		const newest = newestRuns();
		const [datasets, nodes, runs, probes] = await Promise.all([
			api.get('/datasets'),
			api.get(path('/nodes')),
			api.get(path(`/runs${newest.query}`)),
			api.get(path('/probes'))
		]);
		if (gone()) return;
		catalog.datasets = datasets;
		page.busy = datasets.find((one) => one.name === name)?.busy ?? null;
		data.nodes = nodes;
		newest.put(runs);
		data.probes = probes;
		await readRunAgain();
		if (gone()) return;
		versionsChanged();
		readComparisons();
		if (needsPreview()) await readPreview();
		else skipPreview();
	} catch (error) {
		if (!gone()) fail(error);
	} finally {
		refreshing--;
		refreshed = Date.now();
	}
}
