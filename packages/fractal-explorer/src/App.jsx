// The page: the URL of the data, then what it holds. The view is in the fragment of
// the URL (src/lib/fragment.js), so a link opens the same view, and a change of the
// fragment opens it again.
import { useEffect, useState } from 'react';
import { openCatalogue } from './lib/catalogue/v05.js';
import { formatFragment, parseFragment } from './lib/fragment.js';
import OpenBar from './components/OpenBar.jsx';
import Summary from './components/Summary.jsx';
import TableCatalogue from './components/TableCatalogue.jsx';

const readView = () => parseFragment(window.location.hash);

export default function App() {
	const [view, setView] = useState(readView);
	const [state, setState] = useState({ status: 'idle', catalogue: null, error: '', reads: 0 });

	useEffect(() => {
		const changed = () => setView(readView());
		window.addEventListener('hashchange', changed);
		return () => window.removeEventListener('hashchange', changed);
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

	const open = (source, node) => {
		const hash = formatFragment({ source, node, rest: view.rest });
		if (hash === window.location.hash) setView(readView());
		else window.location.hash = hash;
	};

	return (
		<div className="page">
			<header className="top">
				<strong>Fractal explorer</strong>
				<span className="muted">feature tables of a Fractal v3 dataset</span>
			</header>
			<main>
				<OpenBar source={view.source} node={view.node} onOpen={open} busy={state.status === 'loading'} />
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
				{state.status === 'ready' && (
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
