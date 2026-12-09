// What the page says about a project, from the record that the server gives for its
// dataset. Pure functions, with tests for `node --test`.

const many = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

/** The size of a workflow in words. */
export function workflowLine(workflow) {
	if (!workflow || (!workflow.steps && !workflow.scans)) return 'no step yet';
	return [many(workflow.steps, 'step'), workflow.scans ? many(workflow.scans, 'scan') : '']
		.filter(Boolean)
		.join(' · ');
}

// The types that a person counts, in the order of the hierarchy. The collection is
// the dataset itself, and an auxiliary node is no data of the user.
const TYPES = ['plate', 'well', 'image', 'label', 'table'];
const HIDDEN = ['collection', 'auxiliary'];

/** The nodes of a dataset in words: "2 wells · 8 images". */
export function nodeLine(nodes) {
	const counts = nodes?.by_type || {};
	const others = Object.keys(counts)
		.filter((type) => !TYPES.includes(type) && !HIDDEN.includes(type))
		.sort();
	const parts = [...TYPES, ...others].filter((type) => counts[type]).map((type) => many(counts[type], type));
	return parts.join(' · ') || 'no data yet';
}

/** The task packages that a workflow names and that are not registered. */
export const missingPackages = (workflow) => (workflow?.packages || []).filter((one) => !one.registered);

const time = (text) => (text ? Date.parse(text) || 0 : 0);

/**
 * The projects in the order of a list. `recent`: the one that the user opened
 * last comes first, and a project that was never opened counts from its creation.
 */
export function sorted(projects, order = 'recent') {
	const title = (one) => (one.project?.title || one.name).toLowerCase();
	const last = (one) => Math.max(time(one.project?.opened), time(one.project?.created));
	return [...projects].sort((a, b) => {
		if (order === 'recent' && last(a) !== last(b)) return last(b) - last(a);
		return title(a) < title(b) ? -1 : title(a) > title(b) ? 1 : a.name < b.name ? -1 : 1;
	});
}

/** True when each word of the text is in what a person reads of the project. */
export function matches(one, text) {
	const words = text.toLowerCase().split(/\s+/).filter(Boolean);
	const where = [one.name, one.folder, one.project?.title, one.project?.description]
		.filter(Boolean)
		.join('\n')
		.toLowerCase();
	return words.every((word) => where.includes(word));
}

/** A name for the dataset of a title: as `name_of` of the server. */
export function nameOf(title) {
	const strip = (text) => text.replace(/^[-.]+|[-.]+$/g, '');
	const name = strip(strip(title.trim().replace(/[^A-Za-z0-9._-]+/g, '-')).slice(0, 64));
	return name || 'project';
}

/** The folder with this name inside a folder. */
export const inside = (folder, name) => `${folder.replace(/\/+$/, '')}/${name}`;

/** The folder above a folder, or null for a root. */
export function parentOf(folder) {
	const clean = folder.replace(/\/+$/, '');
	const at = clean.lastIndexOf('/');
	if (at < 0 || clean === '') return null;
	return at === 0 ? '/' : clean.slice(0, at);
}

/** The parts of an absolute path, each with the path up to it: for a row of links. */
export function crumbs(path) {
	const parts = path.split('/').filter(Boolean);
	const found = [{ name: '/', path: '/' }];
	parts.forEach((name, index) => found.push({ name, path: `/${parts.slice(0, index + 1).join('/')}` }));
	return found;
}

/** What a request for a new project does with its folder, in words. */
export function planWords(plan) {
	if (!plan) return '';
	const state = {
		new: `Creates the folder ${plan.folder}`,
		empty: `Uses the empty folder ${plan.folder}`,
		dataset: `Opens the dataset that is in ${plan.folder}`,
		content: `Makes a dataset in ${plan.folder}, beside the ${plan.entries} ${plan.entries === 1 ? 'entry' : 'entries'} that it holds`
	};
	return state[plan.state] || '';
}

/** A time as a person says it: "now", "5 min ago", "3 h ago", "2 days ago", or a date. */
export function ago(text, now = Date.now()) {
	const then = time(text);
	if (!then) return '';
	const minutes = Math.floor((now - then) / 60000);
	if (minutes < 1) return 'now';
	if (minutes < 60) return `${minutes} min ago`;
	const hours = Math.floor(minutes / 60);
	if (hours < 24) return `${hours} h ago`;
	const days = Math.floor(hours / 24);
	if (days < 14) return `${days} ${days === 1 ? 'day' : 'days'} ago`;
	return new Date(then).toLocaleDateString();
}

/**
 * A file that a user chose for a new project: a project file as it is, a workflow
 * file as a project file with no title. Throws for any other document.
 */
export function projectOf(document) {
	const FORMAT = 'fractal-lite-project/1';
	if (document && typeof document === 'object' && !Array.isArray(document)) {
		if (document.format === FORMAT) return document;
		if (document.format === undefined && Array.isArray(document.steps)) {
			return { format: FORMAT, workflow: document };
		}
	}
	throw new Error('the file is no project and no workflow of this application');
}
