// The tables of the opened node, after the mock "1 · Open a plate": one row for the
// tables of the same name, kind and task, and the nodes that hold them on demand.
import { freshnessText } from '../lib/catalogue/fresh.js';
import { groupTables } from '../lib/catalogue/tables.js';
import { formatFragment } from '../lib/fragment.js';
import { exploreKey } from '../lib/view.js';
import { VIEWER_WINDOW, viewerAddress } from '../lib/app.js';

export const ROI_VIEWER = import.meta.env.VITE_ROI_VIEWER_URL ?? '';

/**
 * The link to a viewer of the regions of a ROI table of an image: in the Fractal app,
 * its vizarr window; else the ROI viewer page, when the build names one
 * (docs/roi-viewer.md).
 */
export function roiViewerLink(source, table, app = '') {
	if (app) return viewerAddress(app, table.parent, table.name);
	if (!ROI_VIEWER) return '';
	const params = new URLSearchParams({ source, image: table.parent, table: table.name });
	return `${ROI_VIEWER}#${params}`;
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

/** A link to a viewer of regions: in the app, its vizarr window, the same one each time. */
export function RoiLink({ source, table, app }) {
	return (
		<a href={roiViewerLink(source, table, app)} target={app ? VIEWER_WINDOW : undefined} data-testid="roi-link">
			{app ? 'Open in vizarr' : 'ROI viewer'}
		</a>
	);
}

function Open({ group, source, node, app }) {
	const first = group.tables[0];
	if (first.roi) {
		if (!ROI_VIEWER && !app) return <span className="muted">ROI viewer (not configured)</span>;
		if (group.tables.length === 1) return <RoiLink source={source} table={first} app={app} />;
		return <span className="muted">{app ? 'vizarr' : 'ROI viewer'}: one link per image, below</span>;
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

export default function TableCatalogue({ catalogue, app = '' }) {
	const groups = groupTables(catalogue.tables);
	return (
		<section className="card" data-testid="catalogue">
			<h2>Tables</h2>
			<p className="muted small">Kinds follow the ngio table specification. "Written by" is the task in the Fractal block of each table.</p>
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
							<th>Written by</th>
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
								<td data-testid="task">
									{group.task || <span className="muted">unknown</span>}
									{group.tables[0].task.version && <span className="muted small"> {group.tables[0].task.version}</span>}
								</td>
								<td data-testid="open">
									<Open group={group} source={catalogue.source} node={catalogue.node} app={app} />
								</td>
							</tr>
							<tr className="nodes">
								<td colSpan={7}>
									<details>
										<summary>
											{group.tables.length === 1 ? 'The table' : `The ${group.tables.length} tables`}: path and parameters
										</summary>
										<ul>
											{group.tables.map((table) => (
												<li key={table.path} data-testid="table" data-path={table.path}>
													<code>{table.path}</code> <Parameters task={table.task} />
													{table.note && <span className="muted small"> · {table.note}</span>}
													{freshnessText(table.fresh) && <div className="small stale">{freshnessText(table.fresh)}</div>}
													{table.roi && (ROI_VIEWER || app) && (
														<>
															{' '}
															· <RoiLink source={catalogue.source} table={table} app={app} />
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
