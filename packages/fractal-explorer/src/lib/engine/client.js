// The page's side of the engine: requests to the worker as promises.
let next = 0;

export function createEngine() {
	const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
	/** @type {Map<number, { resolve: Function, reject: Function, progress?: Function }>} */
	const pending = new Map();
	worker.onmessage = ({ data }) => {
		const waiting = pending.get(data.id);
		if (!waiting) return;
		if (data.type === 'progress') return waiting.progress?.(data.done, data.total);
		pending.delete(data.id);
		if (data.type === 'done') waiting.resolve(data.result);
		else waiting.reject(new Error(data.message));
	};
	const ask = (message, progress) =>
		new Promise((resolve, reject) => {
			const id = ++next;
			pending.set(id, { resolve, reject, progress });
			worker.postMessage({ ...message, id });
		});
	return {
		/** Open a table: `{ source, tables }`, see src/lib/tables/index.js. */
		open: (spec, progress) => ask({ type: 'open', spec }, progress),
		/** What the plots of a view draw. */
		view: (view) => ask({ type: 'view', view }),
		/** The kept rows of some columns: `{ data, type }`. */
		export: (view, names, format) => ask({ type: 'export', view, names, format }),
		/** The values of row `index` in the columns `names`: `{ index, values }`. */
		row: (index, names) => ask({ type: 'row', index, names }),
		close: () => worker.terminate()
	};
}
