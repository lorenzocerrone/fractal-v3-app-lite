// The page: the URL of the data, then what it holds, then one feature table. The
// view is in the fragment of the URL (src/lib/fragment.js), so a link opens the same
// view. Opening a node or a table is a new entry of the history; a change of the plots
// or the filters replaces the current one.
import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { openCatalogue } from './lib/catalogue/v05.js';
import { formatFragment, parseFragment } from './lib/fragment.js';
import OpenBar from './components/OpenBar.jsx';
import Summary from './components/Summary.jsx';
import TableCatalogue from './components/TableCatalogue.jsx';

// The explorer of a table, with Plotly and the worker, loads with the first table.
const Explore = lazy(() => import('./components/Explore.jsx'));

const readView = () => parseFragment(window.location.hash);

export default function App() {
	const [view, setView] = useState(readView);
	const [state, setState] = useState({ status: 'idle', catalogue: null, error: '', reads: 0 });

	useEffect(() => {
		const changed = () => setView(readView());
		window.addEventListener('hashchange', changed);
		window.addEventListener('popstate', changed);
		return () => {
			window.removeEventListener('hashchange', changed);
			window.removeEventListener('popstate', changed);
		};
	}, []);

	useEffect(() => {
		if (!view.source) {
			setState({ status: 'idle', catalogue: null, error: '', reads: 0 });
			return;
		}
		const stop = new AbortController();
		setState({ status: 'loading', catalogue: null, error: '', reads: 0 });
		openCatalogue({
			source: view.source,
			node: view.node,
			signal: stop.signal,
			onProgress: (reads) => !stop.signal.aborted && setState((now) => ({ ...now, reads }))
		}).then(
			(catalogue) => !stop.signal.aborted && setState({ status: 'ready', catalogue, error: '', reads: catalogue.reads }),
			(error) => !stop.signal.aborted && setState({ status: 'error', catalogue: null, error: error.message, reads: 0 })
		);
		return () => stop.abort();
	}, [view.source, view.node]);

	/** Go to a view: a new entry of the history, or in place of the current one. */
	const go = useCallback((next, { replace = false } = {}) => {
		const hash = formatFragment(next);
		const url = `${window.location.pathname}${window.location.search}${hash}`;
		if (replace) window.history.replaceState(null, '', url);
		else if (hash !== window.location.hash) window.history.pushState(null, '', url);
		setView(parseFragment(hash));
	}, []);

	const open = (source, node) => go({ source, node, rest: view.rest });

	return (
		<div className="page">
			<header className="top">
				<strong>Fractal explorer</strong>
				<span className="muted">feature tables of a Fractal v3 dataset</span>
			</header>
			<main>
				{!view.table && <OpenBar source={view.source} node={view.node} onOpen={open} busy={state.status === 'loading'} />}
				{state.status === 'loading' && (
					<p className="status" role="status" data-testid="loading">
						Reading the metadata… {state.reads} documents
					</p>
				)}
				{state.status === 'error' && (
					<p className="error" role="alert" data-testid="error">
						{state.error}
					</p>
				)}
				{state.status === 'ready' && view.table && (
					<Suspense fallback={<p className="status">Loading the explorer…</p>}>
					<Explore
						key={`${view.source}|${view.node}`}
						catalogue={state.catalogue}
						tableKey={view.table}
						view={view.view}
						onView={(next, options) => go({ ...view, view: next }, options)}
						onTable={(table) => go({ ...view, table, view: null })}
						onBack={() => go({ ...view, table: '', view: null })}
					/>
					</Suspense>
				)}
				{state.status === 'ready' && !view.table && (
					<>
						<Summary catalogue={state.catalogue} />
						<TableCatalogue catalogue={state.catalogue} />
					</>
				)}
				{state.status === 'idle' && (
					<p className="muted">
						Give the URL of a Fractal dataset served over HTTP. The Fractal app opens this page with it
						filled in.
					</p>
				)}
			</main>
		</div>
	);
}
