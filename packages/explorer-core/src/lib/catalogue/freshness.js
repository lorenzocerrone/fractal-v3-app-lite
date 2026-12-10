// Whether a table made from other tables is still their join, as a catalogue that can
// say so (capabilities.freshness) gives it on the table (`TableRecord.fresh`), and the
// one line that tells a person. The check itself is the app's: it needs the provenance
// of the table.

/**
 * @typedef {object} Freshness
 * @property {boolean} current true when the table is the join of the tables there now
 * @property {number} read     the number of tables it was made from
 * @property {string[]} changed paths of tables it read that were written again since
 * @property {string[]} gone    paths of tables it read that are no longer there
 * @property {string[]} added   paths of tables of the same name it did not read
 * @property {string[]} names   the names of the tables it read (`nuclei_features`)
 */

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
