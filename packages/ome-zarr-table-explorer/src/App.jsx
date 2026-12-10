// The page: the URL of an OME-Zarr, then what it holds, then one feature table. The
// view is in the fragment of the URL (explorer-core, lib/fragment.js), so a link opens
// the same view. Opening a node or a table is a new entry of the history; a change of
// the plots or the filters replaces the current one.
import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import TableCatalogue, { roiViewerPage } from 'explorer-core/components/TableCatalogue.jsx';
import { formatFragment, parseFragment } from 'explorer-core/lib/fragment.js';
import { openCatalogue } from './lib/catalogue/plain.js';
import OpenBar from './components/OpenBar.jsx';
import Summary from './components/Summary.jsx';

// The explorer of a table, with Plotly and the worker, loads with the first table.
const Explore = lazy(() => import('explorer-core/components/Explore.jsx'));
const DatasetTree = lazy(() => import('explorer-core/components/DatasetTree.jsx'));

// A ROI table links to the ROI viewer page that the build names (VITE_ROI_VIEWER_URL).
const ROI_VIEWER = roiViewerPage(import.meta.env.VITE_ROI_VIEWER_URL ?? '');
const TREE_ABOUT = 'Built from the OME-Zarr metadata of each node.';

const readView = () => parseFragment(window.location.hash);

export default function App() {
	const [view, setView] = useState(readView);
	const [state, setState] = useState({ status: 'idle', catalogue: null, error: '', reads: 0 });
	const source = view.source;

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
			(catalogue) => !stop.signal.aborted && setState({ status: 'ready', catalogue, error: '', reads: catalogue.reads }),
			(error) => !stop.signal.aborted && setState({ status: 'error', catalogue: null, error: error.message, reads: 0 })
		);
		return () => stop.abort();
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
				<strong>OME-Zarr table explorer</strong>
				<span className="muted">the ngio tables of a plate, a well or an image</span>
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
						<nav className="tabs" aria-label="what to show of the OME-Zarr" data-testid="tabs">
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
							<TableCatalogue catalogue={state.catalogue} roiViewer={ROI_VIEWER} />
						) : (
							<Suspense fallback={<p className="status">Loading the tree…</p>}>
								<DatasetTree
									catalogue={state.catalogue}
									roiViewer={ROI_VIEWER}
									about={TREE_ABOUT}
									selected={view.tree}
									onSelect={(tree) => go({ ...view, tree }, { replace: true })}
								/>
							</Suspense>
						)}
					</>
				)}
				{state.status === 'idle' && (
					<p className="muted">
						Give the URL of an OME-Zarr plate, well or image (0.4 or 0.5) on an HTTP server that answers range requests
						and allows this page (CORS). Its tables follow the ngio table specification.
					</p>
				)}
			</main>
		</div>
	);
}
