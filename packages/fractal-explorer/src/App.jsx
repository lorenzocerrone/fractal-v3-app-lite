// The page: the URL of the data, then what it holds, then one feature table. The
// view is in the fragment of the URL (explorer-core, lib/fragment.js), so a link opens the same
// view. Opening a node or a table is a new entry of the history; a change of the plots
// or the filters replaces the current one.
import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import TableCatalogue, { roiViewerPage } from 'explorer-core/components/TableCatalogue.jsx';
import { formatFragment, parseFragment } from 'explorer-core/lib/fragment.js';
import { KEEP, alive, askFiles, vizarrRoiViewer } from './lib/app.js';
import { openCatalogue, readBlock } from './lib/catalogue/v05.js';
import OpenBar from './components/OpenBar.jsx';
import Summary from './components/Summary.jsx';

// The explorer of a table, with Plotly and the worker, loads with the first table.
const Explore = lazy(() => import('explorer-core/components/Explore.jsx'));
const DatasetTree = lazy(() => import('explorer-core/components/DatasetTree.jsx'));

// A ROI table links to the vizarr window of the app in it (`#app=`), else to the ROI
// viewer page that the build names (VITE_ROI_VIEWER_URL), else to nothing.
const ROI_VIEWER_PAGE = roiViewerPage(import.meta.env.VITE_ROI_VIEWER_URL ?? '');
const TREE_ABOUT = 'Built from fractal_dataset.json and the zarr.json of each node.';

const readView = () => parseFragment(window.location.hash);

export default function App() {
	const [view, setView] = useState(readView);
	const roiViewer = useMemo(() => (view.app ? vizarrRoiViewer(view.app) : ROI_VIEWER_PAGE), [view.app]);
	const [state, setState] = useState({ status: 'idle', catalogue: null, error: '', reads: 0 });
	// In the Fractal app (`#app=<dataset>`): the address of the files, asked of the app,
	// and asked again when the data service is gone (src/lib/app.js).
	const [address, setAddress] = useState({ app: '', url: '', error: '' });
	const [renewals, setRenewals] = useState(0);
	const renew = useCallback(() => setRenewals((count) => count + 1), []);
	// Whether the last failure was already asked for again: one new address, then the error.
	const retried = useRef(false);
	const source = view.app ? (address.app === view.app ? address.url : '') : view.source;

	useEffect(() => {
		if (!view.app) return;
		let gone = false;
		askFiles(view.app).then(
			(url) => !gone && setAddress({ app: view.app, url, error: '' }),
			(error) => !gone && setAddress({ app: view.app, url: '', error: error.message })
		);
		return () => {
			gone = true;
		};
	}, [view.app, renewals]);

	// While the page is open, a request now and then keeps the data service alive; one
	// that is gone (a sleep of the machine, a new start of the app) is asked for again.
	useEffect(() => {
		if (!view.app || !source) return;
		const check = () => alive(source).then((up) => !up && renew());
		const seen = () => document.visibilityState === 'visible' && check();
		const timer = setInterval(check, KEEP);
		document.addEventListener('visibilitychange', seen);
		return () => {
			clearInterval(timer);
			document.removeEventListener('visibilitychange', seen);
		};
	}, [view.app, source, renew]);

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
		if (!source) {
			setState({ status: 'idle', catalogue: null, error: '', reads: 0 });
			return;
		}
		const stop = new AbortController();
		setState({ status: 'loading', catalogue: null, error: '', reads: 0 });
		openCatalogue({
			source,
			node: view.node,
			signal: stop.signal,
			onProgress: (reads) => !stop.signal.aborted && setState((now) => ({ ...now, reads }))
		}).then(
			(catalogue) => {
				if (stop.signal.aborted) return;
				retried.current = false;
				setState({ status: 'ready', catalogue, error: '', reads: catalogue.reads });
			},
			(error) => {
				if (stop.signal.aborted) return;
				// In the app, an address that no longer answers is asked for again, once.
				if (view.app && !retried.current) {
					retried.current = true;
					renew();
					return;
				}
				setState({ status: 'error', catalogue: null, error: error.message, reads: 0 });
			}
		);
		return () => stop.abort();
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [source, view.node]);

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
				{!view.table && !view.app && <OpenBar source={view.source} node={view.node} onOpen={open} busy={state.status === 'loading'} />}
				{view.app && !view.table && (
					<p className="muted small" data-testid="in-app">
						Dataset <strong>{view.app}</strong> of the Fractal app{view.node ? `, node ${view.node}` : ''}.
					</p>
				)}
				{view.app && !source && !address.error && (
					<p className="status" role="status" data-testid="asking">
						Asking the Fractal app where the files of {view.app} are…
					</p>
				)}
				{view.app && address.error && (
					<p className="error" role="alert" data-testid="error">
						{address.error}
					</p>
				)}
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
						key={`${source}|${view.node}`}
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
						<nav className="tabs" aria-label="what to show of the dataset" data-testid="tabs">
							<button type="button" aria-pressed={view.tree === null} onClick={() => go({ ...view, tree: null })} data-testid="tab-tables">
								Tables
							</button>
							<button
								type="button"
								aria-pressed={view.tree !== null}
								onClick={() => go({ ...view, tree: view.tree ?? view.node })}
								data-testid="tab-tree"
							>
								Tree
							</button>
						</nav>
						{view.tree === null ? (
							<TableCatalogue catalogue={state.catalogue} app={view.app} roiViewer={roiViewer} />
						) : (
							<Suspense fallback={<p className="status">Loading the tree…</p>}>
								<DatasetTree
									catalogue={state.catalogue}
									app={view.app}
									roiViewer={roiViewer}
									readBlock={readBlock}
									about={TREE_ABOUT}
									selected={view.tree}
									onSelect={(tree) => go({ ...view, tree }, { replace: true })}
								/>
							</Suspense>
						)}
					</>
				)}
				{state.status === 'idle' && !view.app && (
					<p className="muted">
						Give the URL of a Fractal dataset served over HTTP. The Fractal app opens this page with it
						filled in.
					</p>
				)}
			</main>
		</div>
	);
}
