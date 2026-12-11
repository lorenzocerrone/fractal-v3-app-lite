// The server of the files of a dataset ends by itself after 15 minutes with no
// request, and it is gone after a sleep of the machine or a new start of the
// application. A page that shows a viewer keeps it alive while the page is open, and
// hears when it is gone: it then asks where the files are again. The window of the
// viewer (`routes/view/[name]`) does the same.

const KEEP = 4 * 60_000;

/**
 * Ask the server of the files for the node at `address` now and then, and each time
 * the page comes back in view. `gone()` is called when it does not answer. Answers
 * the function that stops.
 */
export function keepAlive(address, gone) {
	const alive = () => fetch(`${address}/zarr.json`, { method: 'HEAD', cache: 'no-store' }).catch(gone);
	const seen = () => document.visibilityState === 'visible' && alive();
	const timer = setInterval(alive, KEEP);
	document.addEventListener('visibilitychange', seen);
	return () => {
		clearInterval(timer);
		document.removeEventListener('visibilitychange', seen);
	};
}
