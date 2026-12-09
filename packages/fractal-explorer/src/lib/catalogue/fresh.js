// Is a table made from other tables still the join of them? A plate table lists in its
// provenance each table it read, with the hash of that table's node when it read it
// (`provenance.secondary.tables: [{node, path}]`). Each table carries its own hash now
// (`fractal.hash`). The catalogue has read both, so the answer costs no request:
//
// - changed: a table it read has another hash now (a new run wrote it again);
// - gone: a table it read is no longer in the node;
// - added: a table of the same name, under the same node, that it did not read.
//
// Only inputs that are tables count: the hash of the plate itself changes for reasons
// that do not touch the table.

/**
 * @typedef {object} Freshness
 * @property {boolean} current true when the table is the join of the tables there now
 * @property {number} read     the number of tables it was made from
 * @property {string[]} changed paths of tables it read that were written again since
 * @property {string[]} gone    paths of tables it read that are no longer there
 * @property {string[]} added   paths of tables of the same name it did not read
 * @property {string[]} names   the names of the tables it read (`nuclei_features`)
 */

const isTablePath = (path) => {
	const parts = path.split('/');
	return parts.length >= 2 && parts.at(-2) === 'tables';
};

/** The tables in the provenance of a Fractal block: `[{path, hash}]`. */
export function tableInputs(block) {
	const provenance = block?.provenance;
	if (!provenance || typeof provenance !== 'object') return [];
	const entries = [provenance.primary, ...Object.values(provenance.secondary ?? {})].flat();
	return entries
		.filter((entry) => entry && typeof entry.path === 'string' && typeof entry.node === 'string' && isTablePath(entry.path))
		.map((entry) => ({ path: entry.path, hash: entry.node }));
}

/**
 * Whether a table made from other tables is still their join, from the tables of the
 * catalogue. Null for a table made from no table.
 *
 * @param {{ path: string, parent: string, fractal: any }} table
 * @param {{ tables: { path: string, name: string, fractal: any }[] }} catalogue
 * @returns {Freshness | null}
 */
export function freshness(table, catalogue) {
	const inputs = tableInputs(table.fractal);
	if (!inputs.length) return null;
	const now = new Map(catalogue.tables.map((one) => [one.path, one]));
	const read = new Set(inputs.map((input) => input.path));
	const names = [...new Set(inputs.map((input) => input.path.split('/').at(-1)))];
	const changed = [];
	const gone = [];
	for (const input of inputs) {
		const found = now.get(input.path);
		if (!found) gone.push(input.path);
		else if (found.fractal?.hash !== input.hash) changed.push(input.path);
	}
	const under = table.parent ? `${table.parent}/` : '';
	const added = catalogue.tables
		.filter((one) => one.path !== table.path && one.path.startsWith(under) && names.includes(one.name) && !read.has(one.path))
		.map((one) => one.path);
	return { current: !changed.length && !gone.length && !added.length, read: inputs.length, changed, gone, added, names };
}

/** One line for a person: what is out of date, or ''. */
export function freshnessText(fresh) {
	if (!fresh || fresh.current) return '';
	const tables = (count) => `${count} ${count === 1 ? 'table' : 'tables'}`;
	const parts = [];
	if (fresh.changed.length) parts.push(`${tables(fresh.changed.length)} written again since`);
	if (fresh.added.length) parts.push(`${tables(fresh.added.length)} not in it`);
	if (fresh.gone.length) parts.push(`${tables(fresh.gone.length)} no longer there`);
	return `Out of date: of the ${fresh.names.join(', ')} tables, ${parts.join(', ')}.`;
}
