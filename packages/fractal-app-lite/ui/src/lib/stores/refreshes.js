// When the page reads again what the server holds for the dataset, and whether it
// reads the preview then (step S4 of the plan of the centre pane).
//
// Each job that a run applies is a message of the events that says `refresh`: the
// page reads the nodes, the runs, the run on the page and the preview. The preview is
// two analyses of the workflow on the server, about a second each at 10k nodes. So,
// while the dataset is busy, the page reads again at most every DURING_RUN ms, and
// reads the preview only when the centre shows the plan: the workflow view. The other
// views keep the preview of before; when the dataset is no longer busy, or when the
// centre comes to the plan, the page reads it (`readWhenDue` of `workflow.svelte.js`).

/** The wait after a message, outside a run: a burst of messages is one read. */
export const SOON = 150;
/** The least time between two reads again while the dataset is busy. */
export const DURING_RUN = 2000;

/**
 * The time at which the page reads again, after a message that asks for it. `now`:
 * the time of the message; `busy`: what holds the dataset, or null; `pending`: the
 * time of the read that waits, or null; `last`: the end of the last read (`now` while
 * one is on its way). Outside a run, SOON after the last message, as one wait that
 * starts again. During a run, the read that waits stays, and a new one comes
 * DURING_RUN after the last: the messages of the jobs never put it off.
 */
export function refreshAt({ now, busy, pending = null, last = -Infinity }) {
	if (!busy) return now + SOON;
	if (pending !== null) return pending;
	return Math.max(now + SOON, last + DURING_RUN);
}

/** A read again reads the preview: outside a run, when the centre shows the plan, or
 * when the page holds none yet (`held`: it entered the dataset during a run). */
export const readsPreview = ({ busy, centre, held = true }) => !held || !busy || centre === 'workflow';
