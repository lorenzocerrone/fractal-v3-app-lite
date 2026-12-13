// The record of a run for one step: its copy of the workflow and the jobs of the
// step (`GET /api/runs/{run}?step=`), for the step editor, which compares the values
// of the step with the ones of the run. The copy of a run never changes: the page
// asks for it once for each run and step, and asks again after a failed read.
import { api } from '../api.js';

const asked = new Map(); // `${run}|${step}` → the promise of the record
const KEEP = 40;

/** The record of a run with the jobs of one step, read once. */
export function runForStep(run, step) {
	const key = `${run}|${step}`;
	if (!asked.has(key)) {
		if (asked.size >= KEEP) asked.delete(asked.keys().next().value);
		const found = api.get(`/runs/${encodeURIComponent(run)}?step=${encodeURIComponent(step)}`);
		found.catch(() => asked.delete(key));
		asked.set(key, found);
	}
	return asked.get(key);
}
