// At most `count` tasks at once. A plate of 384 wells means about 1,500 small reads:
// all at once they would wait in the queue of the browser and starve the page.

/** A function that runs `task()` when one of `count` places is free. */
export function limit(count) {
	let running = 0;
	/** @type {(() => void)[]} */
	const waiting = [];
	/** @template T @param {() => Promise<T>} task @returns {Promise<T>} */
	return async function run(task) {
		// A place that ends goes straight to the first waiter, so `running` never passes
		// `count`, even when a new task comes before the waiter wakes.
		if (running >= count) await new Promise((resolve) => waiting.push(() => resolve(undefined)));
		else running++;
		try {
			return await task();
		} finally {
			const first = waiting.shift();
			if (first) first();
			else running--;
		}
	};
}
