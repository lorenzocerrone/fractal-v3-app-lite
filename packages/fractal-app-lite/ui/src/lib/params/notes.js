// The note of a run beside a parameter. Pure, with tests for `node --test`.
//
// The key of the context that gives a field of the form the note of a run beside it
// ("Run 13 used 1200"): the step editor sets a function of the name of a parameter,
// which answers `{ run, value, set, kind }` or nothing (`workspace/stepRuns.js`).
export const RUN_NOTES = 'run-notes';

/** A value as the page writes it beside a parameter: a number or a text as it is,
 * null as `none`, an object or a list as JSON. */
export function valueText(value, none = 'none') {
	if (value === null) return none;
	if (typeof value === 'string') return value;
	return JSON.stringify(value);
}
