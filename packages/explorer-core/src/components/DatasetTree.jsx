// The tree of the dataset, after the mock "0 · Dataset tree" (docs/explorer-mocks/):
// a search, filters by kind, and the tree; beside it, the record of the chosen node,
// what it holds, what to do with it, and its Fractal block. Built from the catalogue
// that the page has read (src/lib/tree.js); the block of a label, which the catalogue
// does not read, is read when the label is chosen. The chosen node is in the address.
import { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { formatFragment } from '../lib/fragment.js';
import { HIDABLE, KINDS, buildTree, holds, openAt, recordOf, rows, trail } from '../lib/tree.js';
import { RoiLink } from './TableCatalogue.jsx';

const Viewer = lazy(() => import('./Viewer.jsx'));

export default function DatasetTree({ catalogue, app, selected, onSelect, roiViewer = null, readBlock = null, about = '' }) {
	const root = useMemo(() => buildTree(catalogue), [catalogue]);
	const chosen = (trail(root, selected ?? '') ?? [root]).at(-1);
	const [open, setOpen] = useState(() => openAt(root, chosen.id));
	const [query, setQuery] = useState('');
	const [hidden, setHidden] = useState(() => new Set());
	const shown = useMemo(() => rows(root, { open, query, hidden }), [root, open, query, hidden]);

	const toggle = (id) =>
		setOpen((now) => {
			const next = new Set(now);
			if (next.has(id)) next.delete(id);
			else next.add(id);
			return next;
		});
	const choose = (node) => {
		// A click on the chosen node, or on a closed one, opens or closes it.
		if (node.children.length && (node.id === chosen.id || !open.has(node.id))) toggle(node.id);
		onSelect(node.id);
	};

	return (
		<section className="tree-shell" data-testid="tree">
			<div className="card tree-pane">
				<input
					type="search"
					className="tree-search"
					placeholder="Find a node"
					aria-label="Find a node"
					value={query}
					onChange={(event) => setQuery(event.target.value)}
					data-testid="tree-search"
				/>
				<div className="tree-kinds" role="group" aria-label="kinds shown">
					{HIDABLE.map((kind) => (
						<button
							key={kind}
							type="button"
							className="chip"
							aria-pressed={!hidden.has(kind)}
							data-testid={`kind-${kind}`}
							onClick={() =>
								setHidden((now) => {
									const next = new Set(now);
									if (next.has(kind)) next.delete(kind);
									else next.add(kind);
									return next;
								})
							}
						>
							{KINDS[kind].name}s
						</button>
					))}
				</div>
				<ul className="tree-rows" role="tree" aria-label={`the tree of ${root.label}`} data-testid="tree-rows">
					{shown.map(({ node, depth, open: isOpen }) => (
						<li
							key={node.id}
							role="treeitem"
							aria-level={depth + 1}
							aria-selected={node.id === chosen.id}
							aria-expanded={node.children.length ? isOpen : undefined}
							data-id={node.id}
							data-kind={node.kind}
						>
							<button type="button" className="tree-row" style={{ paddingLeft: 6 + depth * 18 }} onClick={() => choose(node)}>
								<span className="caret" aria-hidden="true">
									{node.children.length ? (isOpen ? '▾' : '▸') : ''}
								</span>
								<span className={`badge kind-${node.kind}`} aria-hidden="true">
									{KINDS[node.kind].badge}
								</span>
								<span className={node.kind === 'group' ? 'tree-label' : 'tree-label mono'}>{node.label}</span>
								<span className="tree-meta">{node.meta}</span>
							</button>
						</li>
					))}
				</ul>
				{shown.length === 0 && <p className="muted small">No node matches “{query}”.</p>}
				{about && <p className="small muted">{about}</p>}
			</div>
			<Details key={chosen.id} node={chosen} catalogue={catalogue} app={app} roiViewer={roiViewer} readBlock={readBlock} />
		</section>
	);
}

/** The record of the chosen node, what it holds, what to do with it, and its block. */
function Details({ node, catalogue, app, roiViewer, readBlock }) {
	const [block, setBlock] = useState(node.kind === 'label' ? undefined : (node.record?.fractal ?? null));
	const [viewing, setViewing] = useState(false);
	// The block of a label: the catalogue lists labels by name only, so the app reads it
	// (`readBlock`); with no reader, a label has no block.
	useEffect(() => {
		if (node.kind !== 'label') return;
		if (!readBlock) {
			setBlock(null);
			return;
		}
		let gone = false;
		readBlock(catalogue.source, node.id).then(
			(found) => !gone && setBlock(found ?? null),
			() => !gone && setBlock(null)
		);
		return () => {
			gone = true;
		};
	}, [node, catalogue.source, readBlock]);

	const link = (change) => formatFragment({ source: catalogue.source, app, ...change });
	const image = node.kind === 'image' ? node.id : node.kind === 'label' ? node.record.parent : null;
	const table = node.kind === 'table' ? node.record : null;
	const contains = holds(node);
	// The Fractal block of the nodes, when the data has them (capabilities.provenance).
	const provenance = catalogue.capabilities?.provenance ?? true;
	return (
		<div className="card tree-details" data-testid="tree-details" data-id={node.id} data-kind={node.kind}>
			<header className="tree-head">
				<span className={`badge kind-${node.kind}`}>{KINDS[node.kind].badge}</span>
				<div>
					<div className="small muted">{KINDS[node.kind].name}</div>
					<h2 className="mono">{node.label}</h2>
					<div className="small muted mono">{node.id || '(the root of the dataset)'}</div>
				</div>
			</header>
			<div className="tree-actions" data-testid="tree-actions">
				{['plate', 'well', 'image'].includes(node.kind) && (
					<a className="button" href={link({ node: node.id })} data-testid="tree-tables">
						Its tables
					</a>
				)}
				{image && (
					<button type="button" onClick={() => setViewing((now) => !now)} aria-pressed={viewing} data-testid="tree-view">
						{viewing ? 'Hide the image' : node.kind === 'label' ? 'Show over its image' : 'Show the image'}
					</button>
				)}
				{table?.explorable && (
					<a className="button primary" href={link({ node: catalogue.node, table: table.path })} data-testid="tree-explore">
						Explore
					</a>
				)}
				{table?.roi && roiViewer && table.level === 'image' && <RoiLink source={catalogue.source} table={table} roiViewer={roiViewer} />}
				{table?.type === 'condition_table' && (
					<span className="small muted">Its columns are conditions in Explore: a colour and a table by condition.</span>
				)}
			</div>
			{viewing && image && (
				<Suspense fallback={<p className="status">Loading the viewer…</p>}>
					<Viewer source={catalogue.source} image={image} label={node.kind === 'label' ? node.label : null} value={null} box={null} masking={null} object={false} />
				</Suspense>
			)}
			<h3>{provenance ? 'Fractal record' : 'Record'}</h3>
			<dl className="record" data-testid="tree-record">
				{block === undefined ? (
					<p className="muted small">Reading…</p>
				) : (
					recordOf(node, block, { provenance }).map(([key, value]) => (
						<div key={key}>
							<dt>{key}</dt>
							<dd className={['path', 'run', 'hash'].includes(key) ? 'mono' : undefined}>{value}</dd>
						</div>
					))
				)}
			</dl>
			<h3>Holds</h3>
			{contains.length ? (
				<dl className="record" data-testid="tree-holds">
					{contains.map(([key, value]) => (
						<div key={key}>
							<dt>{key}</dt>
							<dd>{value}</dd>
						</div>
					))}
				</dl>
			) : (
				<p className="muted small">{node.children.length ? 'Nothing of these kinds.' : 'A leaf: it holds no other node.'}</p>
			)}
			{block && (
				<details>
					<summary>The Fractal block of its zarr.json</summary>
					<pre className="json" data-testid="tree-block">
						{JSON.stringify(block, null, 2)}
					</pre>
				</details>
			)}
		</div>
	);
}
