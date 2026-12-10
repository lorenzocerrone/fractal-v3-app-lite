// The tables of the opened node, after the mock "1 · Open a plate": one row for the
// tables of the same name, kind and task, and the nodes that hold them on demand.
import { freshnessText } from '../lib/catalogue/freshness.js';
import { groupTables } from '../lib/catalogue/tables.js';
import { formatFragment } from '../lib/fragment.js';
import { exploreKey } from '../lib/view.js';

/**
 * How an app links a ROI table of an image to a viewer of its regions. Each app gives
 * one, or null for no link.
 * @typedef {object} RoiViewer
 * @property {(source: string, table: object) => string} href the address of the link
 * @property {string} label  the text of one link
 * @property {string} name   the viewer, in a note about several links
 * @property {string} [target] the window it opens in
 */

/** The ROI viewer page (docs/roi-viewer.md) at `url`, or null with no url. */
export function roiViewerPage(url) {
	if (!url) return null;
	return {
		href: (source, table) => `${url}#${new URLSearchParams({ source, image: table.parent, table: table.name })}`,
		label: 'ROI viewer',
		name: 'ROI viewer'
	};
}

const LEVELS = { plate: 'Plate', well: 'Well', image: 'Image' };

function Parameters({ task }) {
	const entries = Object.entries(task.parameters);
	if (!entries.length) return <span className="muted">no parameters</span>;
	return (
		<span className="parameters">
			{entries.map(([key, value]) => (
				<code key={key}>
					{key}={JSON.stringify(value)}
				</code>
			))}
		</span>
	);
}

/** A link to a viewer of regions, as the app gives it (`RoiViewer`). */
export function RoiLink({ source, table, roiViewer }) {
	return (
		<a href={roiViewer.href(source, table)} target={roiViewer.target} data-testid="roi-link">
			{roiViewer.label}
		</a>
	);
}

function Open({ group, source, node, app, roiViewer }) {
	const first = group.tables[0];
	if (first.roi) {
		if (!roiViewer) return <span className="muted">ROI viewer (not configured)</span>;
		if (group.tables.length === 1) return <RoiLink source={source} table={first} roiViewer={roiViewer} />;
		return <span className="muted">{roiViewer.name}: one link per image, below</span>;
	}
	if (first.explorable) {
		const slow = group.level !== 'plate' && group.tables.length > 1 ? ` (slow: ${group.tables.length} reads)` : '';
		const href = formatFragment({ source, app, node: node ?? '', table: exploreKey(group) });
		return <a href={href}>Explore{slow}</a>;
	}
	return <span className="muted">{first.note || '—'}</span>;
}

/**
 * For a table made from other tables (a plate table): whether it is still their join.
 * Nothing for the other tables.
 */
function Freshness({ group }) {
	const fresh = group.tables.map((table) => table.fresh).filter(Boolean);
	if (!fresh.length) return null;
	const stale = fresh.filter((one) => !one.current);
	if (!stale.length)
		return (
			<span className="badge fresh" data-testid="freshness" title="the join of the tables it was made from, as they are now">
				up to date
			</span>
		);
	return (
		<span className="badge stale" data-testid="freshness" title={stale.map(freshnessText).join(' ')}>
			out of date
		</span>
	);
}

export default function TableCatalogue({ catalogue, app = '', roiViewer = null }) {
	const groups = groupTables(catalogue.tables);
	// The task that wrote each table, when the data says it (capabilities.provenance).
	const provenance = catalogue.capabilities?.provenance ?? true;
	return (
		<section className="card" data-testid="catalogue">
			<h2>Tables</h2>
			<p className="muted small">
				Kinds follow the ngio table specification.{provenance && ' "Written by" is the task in the Fractal block of each table.'}
			</p>
			{groups.length === 0 ? (
				<p data-testid="no-tables">No table in this node.</p>
			) : (
				<table className="cat">
					<thead>
						<tr>
							<th>Table</th>
							<th>Level</th>
							<th>Kind</th>
							<th>Format</th>
							<th>Region</th>
							{provenance && <th>Written by</th>}
							<th>Open</th>
						</tr>
					</thead>
					{groups.map((group) => (
						<tbody key={group.key} data-testid="table-group" data-name={group.name} data-level={group.level}>
							<tr>
								<td>
									<strong>{group.name}</strong>
									<Freshness group={group} />
									<div className="muted small" data-testid="count">
										{group.tables.length === 1 ? group.tables[0].parent || 'the dataset' : `${group.tables.length} tables`}
									</div>
								</td>
								<td data-testid="level">{LEVELS[group.level] ?? group.level}</td>
								<td data-testid="kind">{group.kind}</td>
								<td data-testid="format">{group.format}</td>
								<td data-testid="region">{group.regions.length ? group.regions.join(', ') : 'none'}</td>
								{provenance && (
									<td data-testid="task">
										{group.task || <span className="muted">unknown</span>}
										{group.tables[0].task.version && <span className="muted small"> {group.tables[0].task.version}</span>}
									</td>
								)}
								<td data-testid="open">
									<Open group={group} source={catalogue.source} node={catalogue.node} app={app} roiViewer={roiViewer} />
								</td>
							</tr>
							<tr className="nodes">
								<td colSpan={provenance ? 7 : 6}>
									<details>
										<summary>
											{group.tables.length === 1 ? 'The table' : `The ${group.tables.length} tables`}: {provenance ? 'path and parameters' : 'path'}
										</summary>
										<ul>
											{group.tables.map((table) => (
												<li key={table.path} data-testid="table" data-path={table.path}>
													<code>{table.path}</code> {provenance && <Parameters task={table.task} />}
													{table.note && <span className="muted small"> · {table.note}</span>}
													{freshnessText(table.fresh) && <div className="small stale">{freshnessText(table.fresh)}</div>}
													{table.roi && roiViewer && (
														<>
															{' '}
															· <RoiLink source={catalogue.source} table={table} roiViewer={roiViewer} />
														</>
													)}
												</li>
											))}
										</ul>
									</details>
								</td>
							</tr>
						</tbody>
					))}
				</table>
			)}
		</section>
	);
}
