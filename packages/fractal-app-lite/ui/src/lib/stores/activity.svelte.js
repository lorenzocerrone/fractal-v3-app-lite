// What the application does now and did last, for every project: the page asks
// every few seconds while it is on the screen.
import { api } from '../api.js';

export const activity = $state({ runs: [], busy: [], stamp: '' });

const EVERY = 2000; // milliseconds between two questions

async function read() {
	try {
		const found = await api.get('/activity');
		// One text for what changed: a reader that only wants to know reads it.
		const stamp = JSON.stringify([found.runs.map((one) => [one.run, one.state]), found.busy]);
		const whole = JSON.stringify(found);
		if (whole !== JSON.stringify({ runs: activity.runs, busy: activity.busy })) {
			activity.runs = found.runs;
			activity.busy = found.busy;
		}
		activity.stamp = stamp;
	} catch {
		// The server is away: the next question finds it.
	}
}

/** Ask now, and then again and again. Returns the way to stop. */
export function watch() {
	read();
	const timer = setInterval(() => document.visibilityState === 'visible' && read(), EVERY);
	const seen = () => document.visibilityState === 'visible' && read();
	document.addEventListener('visibilitychange', seen);
	return () => {
		clearInterval(timer);
		document.removeEventListener('visibilitychange', seen);
	};
}

export const activeRuns = () => activity.runs.filter((one) => one.state === 'active');
