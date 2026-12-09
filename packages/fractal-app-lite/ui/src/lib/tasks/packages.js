// The addresses and the words of the Tasks page. Pure functions, with tests for
// `node --test`.

/** The address of a task package, of one version of it, and of one task. */
export function address(name, version = null, task = null) {
	const query = new URLSearchParams();
	if (version) query.set('version', version);
	if (task) query.set('task', task);
	const text = query.toString();
	return `/tasks/${encodeURIComponent(name)}${text ? `?${text}` : ''}`;
}

/** The address of a part of the page that is no package: 'register' or 'install'. */
export const panelAddress = (panel) => `/tasks?show=${panel}`;

/**
 * The package of an address in a list of `{ package, version }`: the one with the
 * name and the version, and with no version the first one with the name. null when
 * the list has none.
 */
export function chosen(packages, name, version = null) {
	if (!name) return null;
	const named = packages.filter((one) => one.package === name);
	return (version ? named.find((one) => one.version === version) : named[0]) ?? null;
}

/** The chip of the environment of a package: a tone and a few words. */
export const STATE = {
	ok: { tone: 'ok', text: 'ready' },
	broken: { tone: 'refuse', text: 'a command is missing' },
	missing: { tone: 'refuse', text: 'no environment' }
};
export const stateOf = (entry) => STATE[entry?.environment?.state] ?? { tone: '', text: 'not known' };

/** Where the environment of a package comes from, in words. */
export function sourceWords(source) {
	if (source === 'version') return 'an environment of its own, for this version';
	if (source === 'package') return 'an environment of its own';
	return 'the default environment, with the harness and the system tasks';
}

const count = (number, one, many = `${one}s`) => `${number} ${number === 1 ? one : many}`;

/** One line about a registered package for the list. */
export function packageLine(entry) {
	const parts = [count(entry.tasks, 'task')];
	if (entry.scan_tasks) parts.push(count(entry.scan_tasks, 'scan task'));
	parts.push(entry.used_by.length ? `used by ${count(entry.used_by.length, 'project')}` : 'not used');
	return parts.join(' · ');
}

/**
 * The tasks of a manifest for a list: the scan tasks first, as a workflow starts
 * with them. `text` keeps the tasks whose name or description holds it.
 */
export function tasksOf(manifest, text = '') {
	const wanted = text.trim().toLowerCase();
	const all = [
		...(manifest?.scan_tasks || []).map((task) => ({ task, scan: true })),
		...(manifest?.tasks || []).map((task) => ({ task, scan: false }))
	].map((one) => ({ ...one, key: `${one.scan ? 'scan' : 'task'}:${one.task.name}:${one.task.ome_zarr_version}` }));
	if (!wanted) return all;
	return all.filter(({ task }) => `${task.name}\n${task.description || ''}`.toLowerCase().includes(wanted));
}

/**
 * The first sentence of the description of a task, for one line of a list. A
 * manifest breaks its lines where its source does: the line breaks are spaces here.
 */
export function firstLine(task) {
	const first = (task.description || '').trim().split(/\n\s*\n/)[0].replace(/\s+/g, ' ');
	const end = first.search(/[.!?](\s|$)/);
	return end < 0 ? first : first.slice(0, end + 1);
}

/** What one job of a task needs from the runner, in a few words; '' with nothing. */
export function resourceWords(resources) {
	if (!resources) return '';
	const parts = [];
	if (resources.cpus_per_task) parts.push(count(resources.cpus_per_task, 'CPU'));
	if (resources.mem) parts.push(`${resources.mem} MB of memory`);
	if (resources.needs_gpu) parts.push('a GPU');
	return parts.join(' · ');
}

/** What the user reads before a package is removed from the application. */
export function removeWords(entry) {
	const lines = [
		'The application forgets the manifest of this package.',
		'Its environment stays as it is, and so do the nodes that its tasks created.'
	];
	if (entry.used_by.length)
		lines.push(
			`${count(entry.used_by.length, 'project uses', 'projects use')} it. The next run of such a project is refused until the package is registered again.`
		);
	return lines;
}
