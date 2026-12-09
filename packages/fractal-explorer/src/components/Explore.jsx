// Explore one feature table, after the mock "2 · Explore a feature table": the
// filters in order with the count after each, a scatter plot with a lasso, a
// histogram with a range, the heatmap of the plate, the export and the share link.
// The engine works in a worker (src/lib/engine); the view is in the URL. A click on a
// point opens its object in the image (Viewer.jsx, loaded on the first click).
import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { centroidBox, imageOf, labelOf, locatingColumns, maskingTable } from '../lib/locate.js';
import { createEngine } from '../lib/engine/client.js';
import { MOST_COLOURS } from '../lib/engine/core.js';
import { CATEGORIES, drawHeatmap, drawHistogram, drawScatter } from '../lib/plots/index.js';
import { freshnessText } from '../lib/catalogue/fresh.js';
import { completeView, edgeWells, explorable, features, filterText, tableSpec } from '../lib/view.js';
import Plot from './Plot.jsx';

const Viewer = lazy(() => import('./Viewer.jsx'));

const number = (value) => (value === null || value === undefined ? '—' : Number(value).toLocaleString('en-US'));
const short = (value) => Number(Number(value).toPrecision(6));

export default function Explore({ catalogue, tableKey, view: wanted, onView, onTable, onBack }) {
	const engine = useRef(null);
	const [table, setTable] = useState({ status: 'opening', columns: [], rows: 0, parts: 0, done: 0, total: 0, error: '' });
	const [result, setResult] = useState(null);
	// The view that `result` answers: the tests wait for the one they asked for.
	const [answered, setAnswered] = useState('');
	const [stamp, setStamp] = useState(0);
	const [error, setError] = useState('');
	const choices = useMemo(() => explorable(catalogue), [catalogue]);
	const record = useMemo(
		() => catalogue.tables.find((one) => one.path === tableKey || `images:${one.name}` === tableKey),
		[catalogue, tableKey]
	);
	const indexKey = record?.indexKey ?? 'label';
	// The colours of the values of a condition: one object for each answer, so the plot
	// draws again only for a new answer.
	const colours = useMemo(() => colourMap(result?.scatter?.colour), [result]);

	// The worker lives as long as the view.
	useEffect(() => {
		engine.current = createEngine();
		return () => engine.current.close();
	}, []);

	// Open the table.
	useEffect(() => {
		let gone = false;
		setResult(null);
		setError('');
		let spec;
		try {
			spec = tableSpec(catalogue, tableKey);
		} catch (problem) {
			setTable({ status: 'error', columns: [], rows: 0, parts: 0, done: 0, total: 0, error: problem.message });
			return;
		}
		const total = spec.tables.length;
		setTable({ status: 'opening', columns: [], rows: 0, parts: total, done: 0, total, error: '' });
		engine.current
			.open(spec, (done, of) => !gone && setTable((now) => ({ ...now, done, total: of })))
			.then(
				(opened) =>
					!gone &&
					setTable({
						status: 'open',
						columns: opened.columns,
						rows: opened.rows,
						parts: opened.parts,
						conditions: opened.conditions,
						several: opened.several,
						done: total,
						total,
						error: ''
					}),
				(problem) => !gone && setTable({ status: 'error', columns: [], rows: 0, parts: 0, done: 0, total, error: problem.message })
			);
		return () => {
			gone = true;
		};
	}, [catalogue, tableKey]);

	const view = useMemo(
		() => (table.status === 'open' ? completeView(wanted, table.columns, indexKey) : null),
		[wanted, table, indexKey]
	);
	const viewText = view ? JSON.stringify(view) : '';
	// What an answer of the engine is for: the table and the view. Two tables with the
	// same columns (a plate table and its image tables) have the same view. The object
	// in the viewer changes no plot.
	const question = view ? `${tableKey}\u0000${JSON.stringify({ ...view, object: undefined })}` : '';

	// The object of the view: its row, then its image, its label and its place.
	const [object, setObject] = useState(null);
	const objectIndex = view?.object ?? null;
	useEffect(() => {
		if (objectIndex === null || table.status !== 'open') {
			setObject(null);
			return;
		}
		let gone = false;
		const names = [...new Set([...locatingColumns(table.columns, indexKey), view.x, view.y])];
		setObject({ index: objectIndex, state: 'reading' });
		engine.current.row(objectIndex, names).then(
			({ values }) => {
				if (gone) return;
				const image = imageOf(catalogue, tableKey, values);
				const label = image ? labelOf(catalogue, tableKey, image) : null;
				setObject({
					index: objectIndex,
					state: image ? 'found' : 'no image',
					values,
					image,
					label,
					value: values[indexKey] ?? null,
					box: centroidBox(values),
					masking: image && label ? maskingTable(catalogue, image, label) : null
				});
			},
			(problem) => !gone && setObject({ index: objectIndex, state: 'error', error: problem.message })
		);
		return () => {
			gone = true;
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [objectIndex, table.status, tableKey, catalogue]);

	// Keep the URL complete: the defaults go in, so the link shows the same view.
	useEffect(() => {
		if (view && JSON.stringify(wanted) !== viewText) onView(view, { replace: true });
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [viewText]);

	// Each view: the worker loads what it needs and computes the plots.
	useEffect(() => {
		if (!view) return;
		let gone = false;
		engine.current.view(view).then(
			(answer) => {
				if (gone) return;
				setResult(answer);
				setAnswered(question);
				setStamp((now) => now + 1);
				setError('');
			},
			(problem) => !gone && setError(problem.message)
		);
		return () => {
			gone = true;
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [question]);

	const change = useCallback((part) => onView({ ...view, ...part }), [view, onView]);
	const addFilter = useCallback((filter) => change({ filters: [...view.filters, filter] }), [view, change]);

	if (table.status === 'error') {
		return (
			<Shell catalogue={catalogue} choices={choices} tableKey={tableKey} onTable={onTable} onBack={onBack}>
				<p className="error" role="alert" data-testid="error">
					{table.error}
				</p>
			</Shell>
		);
	}
	if (table.status === 'opening' || !view) {
		return (
			<Shell catalogue={catalogue} choices={choices} tableKey={tableKey} onTable={onTable} onBack={onBack}>
				<p className="status" role="status" data-testid="opening">
					Opening the table{table.total > 1 ? `s: ${table.done} of ${table.total} read` : '…'}
				</p>
			</Shell>
		);
	}

	const names = features(table.columns, indexKey);
	const plate = result?.plate;
	const statLabel = view.stat === 'count' ? 'rows kept' : `${view.stat} of ${view.heat}`;

	return (
		<Shell catalogue={catalogue} choices={choices} tableKey={tableKey} onTable={onTable} onBack={onBack}>
			{table.parts > 1 && (
				<p className="warning" data-testid="parts-warning">
					{table.parts} image tables, one read each. A plate table opens in one read of each column: a task that
					writes one for the plate makes this faster.
				</p>
			)}
			<Stale record={record} choices={choices} onTable={onTable} />
			{error && (
				<p className="error" role="alert" data-testid="error">
					{error}
				</p>
			)}
			<div className="explore" data-testid="explore" data-ready={String(answered === question)} data-stamp={stamp}>
				<aside className="side">
					<section className="card" data-testid="columns">
						<h3>Columns loaded</h3>
						<p className="small muted">
							{result ? `${result.loaded.length} of ${table.columns.length}` : '…'}: a new feature reads just that
							column.
						</p>
						<p className="small" data-testid="loaded">
							{(result?.loaded ?? []).join(', ')}
						</p>
					</section>
					<Filters view={view} result={result} table={table} onChange={change} addFilter={addFilter} />
					<Export engine={engine} view={view} columns={table.columns} name={record?.name ?? 'table'} />
				</aside>
				<div className="plots">
					{/* The scatter, and the object of a clicked point beside it. */}
					<div className={object ? 'pair' : undefined} data-testid="scatter-row">
						<section className="card">
							<header className="plot-head">
								<h3>Scatter</h3>
								<Select label="x" value={view.x} options={names} onChange={(x) => change({ x })} />
								<Select label="y" value={view.y} options={names} onChange={(y) => change({ y })} />
								{table.conditions?.length > 0 && (
									<Select
										label="colour"
										value={view.color ?? ''}
										options={['', ...table.conditions]}
										labels={{ '': 'none' }}
										onChange={(color) => change({ color: color || null })}
									/>
								)}
								<span className="small muted" data-testid="scatter-note">
									{result?.scatter ? scatterNote(result.scatter) : ''}
								</span>
								{!object && (
									<span className="small muted" data-testid="object-hint">
										{result?.scatter?.mode === 'density'
											? 'A density: filter the rows down to points, then click one to see its object in the image.'
											: 'Click a point to see its object in the image.'}
									</span>
								)}
							</header>
							<Plot
								testId="scatter"
								stamp={stamp}
								draw={drawScatter}
								data={result?.scatter}
								options={{
									x: view.x,
									y: view.y,
									colours,
									marked: object?.values ? { x: object.values[view.x], y: object.values[view.y] } : null,
									onPoint: (row) => change({ object: row }),
									onLasso: (points) =>
										addFilter({ kind: 'polygon', x: view.x, y: view.y, points: points.map(([px, py]) => [short(px), short(py)]) })
								}}
							/>
						</section>
						{object && (
							<ObjectCard
								object={object}
								source={catalogue.source}
								view={view}
								indexKey={indexKey}
								onClose={() => change({ object: undefined })}
							/>
						)}
					</div>
					<section className="card">
						<header className="plot-head">
							<h3>Histogram</h3>
							<Select label="feature" value={view.hist} options={names} onChange={(hist) => change({ hist })} />
							<span className="small muted">Drag along the axis for a range filter.</span>
						</header>
						<Plot
							testId="histogram"
							stamp={stamp}
							height={240}
							draw={drawHistogram}
							data={result?.histogram}
							options={{
								column: view.hist,
								onRange: (min, max) => addFilter({ kind: 'range', column: view.hist, min: short(min), max: short(max) })
							}}
						/>
					</section>
					<section className="card">
						<header className="plot-head">
							<h3>Plate</h3>
							<Select label="feature" value={view.heat} options={names} onChange={(heat) => change({ heat })} />
							<Select label="statistic" value={view.stat} options={['mean', 'median', 'count']} onChange={(stat) => change({ stat })} />
							{view.well ? (
								<span className="small" data-testid="selected-well">
									Well <strong>{view.well}</strong>: {wellCount(plate, view.well)} rows kept, in orange in the scatter ·{' '}
									<button type="button" className="link" onClick={() => change({ well: null })}>
										clear
									</button>
								</span>
							) : (
								<span className="small muted">Click a well to mark its rows in the scatter.</span>
							)}
						</header>
						{plate ? (
							<Plot
								testId="heatmap"
							stamp={stamp}
								height={Math.max(220, plate.rows.length * 26 + 60)}
								draw={drawHeatmap}
								data={plate}
								options={{
									label: statLabel,
									selected: view.well,
									onWell: (well) => change({ well: well === view.well ? null : well })
								}}
							/>
						) : (
							<p className="muted">{result ? 'This table has no columns row and column: no plate.' : '…'}</p>
						)}
					</section>
					{table.conditions?.length > 0 && (
						<Conditions view={view} result={result} table={table} statLabel={statLabel} onChange={change} addFilter={addFilter} />
					)}
					{result && (
						<p className="small muted" data-testid="times">
							In the worker: load {Math.round(result.times.load)} ms, filters {Math.round(result.times.filter)} ms,
							scatter {Math.round(result.times.scatter)} ms, plate {Math.round(result.times.plate)} ms.
						</p>
					)}
				</div>
			</div>
		</Shell>
	);
}

const wellCount = (plate, well) => {
	if (!plate) return '—';
	const r = plate.rows.indexOf(well.slice(0, -2));
	const c = plate.columns.indexOf(Number(well.slice(-2)));
	return r >= 0 && c >= 0 ? number(plate.counts[r][c]) : '0';
};

/** The colour of each value of a condition, by its place among all the values. */
function colourMap(colour) {
	if (!colour?.drawn) return null;
	return Object.fromEntries(colour.labels.map((label, k) => [label, CATEGORIES[k]]));
}

function scatterNote(data) {
	if (data.mode === 'density') return `Density of ${number(data.kept)} kept rows: more than 300,000 to draw as points.`;
	if (data.colour && !data.colour.drawn)
		return `${data.colour.column} has ${data.colour.labels.length} values, more than ${MOST_COLOURS} colours: see the table by condition.`;
	if (!data.out) return `${number(data.kept.x.length)} kept points; the ${number(data.total - data.kept.x.length)} filtered out are not drawn.`;
	return `${number(data.kept.x.length)} kept, ${number(data.out.x.length)} filtered out.`;
}

/**
 * A plate table that is no longer the join of the image tables it was made from: say
 * so, and offer the image tables, which are what is on disk now.
 */
function Stale({ record, choices, onTable }) {
	const text = freshnessText(record?.fresh);
	if (!text) return null;
	const instead = record.fresh.names.map((name) => choices.find((choice) => choice.key === `images:${name}`)).find(Boolean);
	return (
		<p className="warning" role="status" data-testid="stale-warning">
			{text} The plots show the table as it was written; run its task again to bring it up to date.
			{instead && (
				<>
					{' '}
					<button type="button" className="link" onClick={() => onTable(instead.key)} data-testid="use-image-tables">
						Explore the {instead.count} image tables {instead.name} instead
					</button>
				</>
			)}
		</p>
	);
}

function Shell({ catalogue, choices, tableKey, onTable, onBack, children }) {
	const [copied, setCopied] = useState(false);
	const share = async () => {
		await navigator.clipboard?.writeText(window.location.href).catch(() => {});
		setCopied(true);
		setTimeout(() => setCopied(false), 1500);
	};
	return (
		<section className="explore-shell">
			<header className="card explore-head">
				<button type="button" className="link" onClick={onBack} data-testid="back">
					← Tables of {catalogue.dataset ? `dataset ${catalogue.dataset.name}` : catalogue.node}
				</button>
				<label>
					<span>Feature table</span>
					<select value={tableKey} onChange={(event) => onTable(event.target.value)} data-testid="table-picker">
						{choices.map((choice) => (
							<option key={choice.key} value={choice.key}>
								{choice.name} · {choice.level === 'image' ? `${choice.count} image tables` : choice.level} · {choice.format}
							</option>
						))}
					</select>
				</label>
				<button type="button" onClick={share} data-testid="share">
					{copied ? 'Link copied' : 'Share link'}
				</button>
			</header>
			{children}
		</section>
	);
}

/**
 * The rows kept for each value of a condition, with the statistic of the feature of
 * the plate: the table of the conditions, which is also what the colours of the
 * scatter mean. A click on a value keeps only its rows.
 */
function Conditions({ view, result, table, statLabel, onChange, addFilter }) {
	const groups = result?.groups;
	const colours = view.color === view.by ? colourMap(result?.scatter?.colour) : null;
	const format = (value) => (value === null ? '—' : view.stat === 'count' ? number(value) : Number(value.toPrecision(4)));
	return (
		<section className="card" data-testid="conditions">
			<header className="plot-head">
				<h3>By condition</h3>
				<Select label="condition" value={view.by} options={table.conditions} onChange={(by) => onChange({ by })} />
				<span className="small muted">The statistic of the plate, for each value. Click a value to keep only its rows.</span>
			</header>
			{table.several?.length > 0 && (
				<p className="small muted" data-testid="several">
					{table.several.length} {table.several.length === 1 ? 'image has' : 'images have'} more than one value of a condition: its
					values are one, joined with commas.
				</p>
			)}
			{groups ? (
				<table className="by-condition" data-testid="by-condition">
					<thead>
						<tr>
							<th>{groups.column}</th>
							<th className="number">rows kept</th>
							<th className="number">{statLabel}</th>
						</tr>
					</thead>
					<tbody>
						{groups.rows.map((group) => (
							<tr key={group.label} data-label={group.label}>
								<td>
									{colours && <span className="swatch" style={{ background: colours[group.label] ?? '#9aa1ab' }} />}
									<button type="button" className="link" onClick={() => addFilter({ kind: 'values', column: groups.column, values: [group.label] })}>
										{group.label}
									</button>
								</td>
								<td className="number">{number(group.rows)}</td>
								<td className="number" data-testid="group-value">
									{format(group.value)}
								</td>
							</tr>
						))}
					</tbody>
				</table>
			) : (
				<p className="muted">…</p>
			)}
		</section>
	);
}

function Select({ label, value, options, onChange, labels = {} }) {
	return (
		<label className="select">
			<span>{label}</span>
			<select value={value ?? ''} onChange={(event) => onChange(event.target.value)} aria-label={label}>
				{options.map((option) => (
					<option key={option} value={option}>
						{labels[option] ?? option}
					</option>
				))}
			</select>
		</label>
	);
}

function Filters({ view, result, table, onChange, addFilter }) {
	const [min, setMin] = useState('');
	const [max, setMax] = useState('');
	const remove = (index) => onChange({ filters: view.filters.filter((_, i) => i !== index) });
	const addRange = (event) => {
		event.preventDefault();
		const low = min === '' ? null : Number(min);
		const high = max === '' ? null : Number(max);
		if (low === null && high === null) return;
		addFilter({ kind: 'range', column: view.hist, min: low, max: high });
		setMin('');
		setMax('');
	};
	const plate = result?.plate;
	return (
		<section className="card" data-testid="filters">
			<h3>Filters</h3>
			<p className="small muted">Applied in order, in the worker.</p>
			<ol className="filters">
				<li>
					<span>All rows</span>
					<strong data-testid="all-rows">{number(table.rows)}</strong>
				</li>
				{view.filters.map((filter, i) => (
					<li key={i} data-testid="filter">
						<span>
							<span className="muted small">{filter.kind}</span> {filterText(filter)}
						</span>
						<strong data-testid="after">{number(result?.steps?.[i])}</strong>
						<button type="button" className="link" aria-label={`remove filter ${i + 1}`} onClick={() => remove(i)}>
							×
						</button>
					</li>
				))}
				<li className="kept">
					<span>Rows kept</span>
					<strong data-testid="kept">{number(result?.kept)}</strong>
				</li>
			</ol>
			<form className="add-range" onSubmit={addRange}>
				<span className="small">+ Range on {view.hist}</span>
				<input aria-label="range minimum" value={min} onChange={(event) => setMin(event.target.value)} placeholder="min" inputMode="decimal" />
				<input aria-label="range maximum" value={max} onChange={(event) => setMax(event.target.value)} placeholder="max" inputMode="decimal" />
				<button type="submit">Add</button>
			</form>
			<p className="small">
				<button
					type="button"
					className="link"
					disabled={!plate}
					onClick={() => addFilter({ kind: 'values', column: 'well', values: edgeWells(plate.rows, plate.columns), exclude: true })}
				>
					+ Exclude edge wells
				</button>
				<span className="muted"> · + Lasso: draw on the scatter plot.</span>
			</p>
		</section>
	);
}

function Export({ engine, view, columns, name }) {
	const all = ['well', ...columns.map((column) => column.name)];
	const [picked, setPicked] = useState(() => all.filter((one) => ['row', 'column', 'path_in_well', 'label', view.x, view.y].includes(one)));
	const [format, setFormat] = useState('csv');
	const [state, setState] = useState('');
	const download = async () => {
		setState('Writing…');
		try {
			const names = all.filter((one) => picked.includes(one));
			const out = await engine.current.export(view, names, format);
			const url = URL.createObjectURL(new Blob([out.data], { type: out.type }));
			const link = document.createElement('a');
			link.href = url;
			link.download = `${name}-filtered.${format}`;
			link.click();
			setTimeout(() => URL.revokeObjectURL(url), 10_000);
			setState('');
		} catch (problem) {
			setState(problem.message);
		}
	};
	return (
		<section className="card" data-testid="export">
			<h3>Export</h3>
			<p className="small muted">The kept rows of the columns picked here.</p>
			<select
				multiple
				size={6}
				value={picked}
				onChange={(event) => setPicked([...event.target.selectedOptions].map((option) => option.value))}
				aria-label="columns to export"
			>
				{all.map((one) => (
					<option key={one} value={one}>
						{one}
					</option>
				))}
			</select>
			<div className="export-row">
				<select value={format} onChange={(event) => setFormat(event.target.value)} aria-label="format">
					<option value="csv">CSV</option>
					<option value="parquet">Parquet</option>
				</select>
				<button type="button" onClick={download} disabled={!picked.length}>
					Download
				</button>
			</div>
			{state && <p className="small">{state}</p>}
		</section>
	);
}

/** The object of a clicked point: its values, and its image in the viewer. */
function ObjectCard({ object, source, view, indexKey, onClose }) {
	const values = object.values ?? {};
	const shown = [indexKey, 'row', 'column', 'path_in_well', view.x, view.y].filter(
		(name, at, all) => name in values && all.indexOf(name) === at
	);
	return (
		<section className="card" data-testid="object" data-state={object.state}>
			<header className="plot-head">
				<h3>Object</h3>
				<span className="small" data-testid="object-name">
					{object.state === 'reading' && `Row ${object.index}…`}
					{object.image && (
						<>
							{object.label ? `${object.label} ${object.value ?? ''}` : `row ${object.index}`} in{' '}
							<strong>{object.image}</strong>
						</>
					)}
				</span>
				<button type="button" className="link" onClick={onClose} data-testid="object-close">
					close
				</button>
			</header>
			{object.state === 'error' && (
				<p className="error" role="alert">
					{object.error}
				</p>
			)}
			{object.state === 'no image' && (
				<p className="warning" data-testid="object-no-image">
					Row {object.index} names no image of this node: the table has no place for it, or its image is not here.
				</p>
			)}
			{shown.length > 0 && (
				<dl className="values small" data-testid="object-values">
					{shown.map((name) => (
						<div key={name}>
							<dt>{name}</dt>
							<dd>{typeof values[name] === 'number' ? Number(values[name].toPrecision(6)) : String(values[name] ?? '—')}</dd>
						</div>
					))}
				</dl>
			)}
			{object.image && (
				<Suspense fallback={<p className="status">Loading the viewer…</p>}>
					<Viewer
						key={object.image}
						source={source}
						image={object.image}
						label={object.label}
						value={object.value}
						box={object.box}
						masking={object.masking}
					/>
				</Suspense>
			)}
		</section>
	);
}
