// The regions of a ROI table over the image: a plugin of the window
// (`plugins.js`). On when the address of the window has `table`:
//
//   table=<name>          a table of the image: its regions are drawn, and listed
//   roi=<name>            the region that is chosen: the camera starts on it
//   view=<x>,<y>,<zoom>   the camera; it starts here, before `roi`
//
// A click on a region in the list moves the camera to it. A click on a region in
// the image chooses it in the list, and the camera stays. The window writes the
// choice and the camera back into its address, so a reload keeps the view.
// The design, and what was found on the way: `docs/roi-viewer.md`.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PolygonLayer } from './deck.js';
import { cameraOn, cameraText, outline, regionAt } from '../geometry.js';
import { locate, readRoiTable } from '../rois.js';
import { numbers } from '../window.js';

const RED = [255, 0, 0, 255];
const YELLOW = [255, 255, 0, 255];
const WRITE_AFTER = 300; // ms of a camera at rest before it goes to the address

export function useRegions({ source, query, setQuery, info, view, setView }) {
	const name = query.get('table');
	const [table, setTable] = useState(null);
	const [error, setError] = useState(null);
	const [chosen, setChosen] = useState(() => query.get('roi'));
	const [hovered, setHovered] = useState(null);

	useEffect(() => {
		if (!name) return;
		let gone = false;
		setTable(null);
		setError(null);
		readRoiTable(locate(source), name).then(
			(read) => !gone && setTable(read),
			(reason) => !gone && setError(reason?.message || String(reason))
		);
		return () => {
			gone = true;
		};
	}, [source, name]);

	// The first camera, once vizarr has fitted the image: `view`, or else the region
	// `roi`. One time.
	const size = info?.viewport ?? null;
	const ready = Boolean(info?.imageBounds) && info?.isLoading === false && size !== null;
	const placed = useRef(false);
	useEffect(() => {
		if (!name || placed.current || !ready) return;
		const start = numbers(query.get('view'), 3);
		const region = table?.regions.find((one) => one.name === chosen);
		if (start) setView({ target: [start[0], start[1]], zoom: start[2] });
		else if (region) setView(cameraOn(region, size));
		else if (chosen && !table && !error) return; // the table is not read yet
		placed.current = true;
	}, [name, ready, table, error, chosen, size, query, setView]);

	// The camera goes to the address when it rests.
	useEffect(() => {
		if (!name || !view || !placed.current) return;
		const timer = setTimeout(() => setQuery({ view: cameraText(view) }), WRITE_AFTER);
		return () => clearTimeout(timer);
	}, [name, view, setQuery]);

	const regions = table?.regions;
	const layers = useMemo(
		() =>
			regions
				? [
						new PolygonLayer({
							id: 'roi-regions',
							data: regions,
							getPolygon: outline,
							filled: false,
							stroked: true,
							getLineColor: (one) => (one.name === chosen ? YELLOW : RED),
							getLineWidth: (one) => (one.name === chosen || one.name === hovered ? 3 : 2),
							lineWidthUnits: 'pixels',
							updateTriggers: { getLineColor: chosen, getLineWidth: [chosen, hovered] }
						})
					]
				: [],
		[regions, chosen, hovered]
	);

	const choose = useCallback(
		(region) => {
			setChosen(region?.name ?? null);
			setQuery({ roi: region?.name ?? null });
		},
		[setQuery]
	);

	// The callbacks of vizarr are made one time: they read the regions from here.
	const now = useRef(regions);
	now.current = regions;
	const onClick = useCallback(
		(point) => {
			if (!now.current) return false;
			const region = regionAt(point, now.current);
			choose(region);
			return region !== null; // a click on no region goes on to vizarr
		},
		[choose]
	);
	const onHover = useCallback((point) => {
		setHovered(point && now.current ? (regionAt(point, now.current)?.name ?? null) : null);
	}, []);

	// The chosen row in sight, when the choice comes from the image.
	const list = useRef(null);
	useEffect(() => {
		if (!chosen) return;
		list.current?.querySelector(`[data-name="${CSS.escape(chosen)}"]`)?.scrollIntoView({ block: 'nearest' });
	}, [chosen]);

	if (!name) return null;
	const panel = (
		<aside
			data-testid="regions"
			data-view={JSON.stringify(view)}
			data-size={JSON.stringify(size)}
			data-chosen={chosen ?? ''}
			data-regions={JSON.stringify(regions ?? [])}
			style={{
				position: 'absolute',
				top: 8,
				right: 8,
				zIndex: 2,
				width: 200,
				maxHeight: 'calc(100% - 16px)',
				overflow: 'auto',
				padding: '6px 8px',
				borderRadius: 6,
				background: 'rgba(0, 0, 0, 0.72)',
				color: '#fff',
				font: '12px system-ui, sans-serif'
			}}
		>
			<div style={{ fontWeight: 600, marginBottom: 4 }}>
				{name}
				{table && <span style={{ opacity: 0.7, fontWeight: 400 }}> · {table.regions.length} regions</span>}
			</div>
			{error && <div data-testid="regions-error">{error}</div>}
			{!table && !error && <div style={{ opacity: 0.7 }}>reading the table…</div>}
			{table && (
				<ul ref={list} style={{ listStyle: 'none', margin: 0, padding: 0 }}>
					{table.regions.map((region) => (
						<li key={region.name} data-name={region.name}>
							<button
								type="button"
								aria-pressed={region.name === chosen}
								onClick={() => {
									choose(region);
									if (size) setView(cameraOn(region, size));
								}}
								style={{
									width: '100%',
									textAlign: 'left',
									padding: '1px 4px',
									border: 'none',
									borderRadius: 3,
									cursor: 'pointer',
									color: 'inherit',
									background: region.name === chosen ? 'rgba(255, 255, 0, 0.3)' : 'transparent'
								}}
							>
								{region.name}
							</button>
						</li>
					))}
				</ul>
			)}
		</aside>
	);
	return { layers, onClick, onHover, cursor: hovered ? 'pointer' : undefined, panel };
}
