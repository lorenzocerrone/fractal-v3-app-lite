// The words and the colours that every part of the runs shares.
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
