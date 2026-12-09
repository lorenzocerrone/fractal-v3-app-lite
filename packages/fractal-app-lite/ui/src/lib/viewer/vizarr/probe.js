// A plugin that shows that the window can add to vizarr, and how. It is for the
// tests, and it is the example to copy: it does nothing unless the address of
// the window has `probe`.
//
//   probe=<x>,<y>,<width>,<height>   a red rectangle, in the coordinates of the view
//   view=<x>,<y>,<zoom>              the camera, set when the image is there
//
// It writes down what comes back from vizarr: the camera, the point under the
// pointer, the last click, and the bounds of the image.
import { PolygonLayer } from './deck.js';
import { createElement, useCallback, useEffect, useMemo, useState } from 'react';
import { corners, numbers } from '../window.js';

const place = (point) => (point ? `${point[0].toFixed(1)}, ${point[1].toFixed(1)}` : '–');

export function useProbe({ query, info, view, setView }) {
	const on = query.has('probe');
	const box = useMemo(() => numbers(query.get('probe'), 4), [query]);
	const start = useMemo(() => numbers(query.get('view'), 3), [query]);
	const [hover, setHover] = useState(null);
	const [click, setClick] = useState(null);

	// The camera of the address, one time, when vizarr has fitted the image.
	const ready = Boolean(info?.imageBounds) && info?.isLoading === false;
	useEffect(() => {
		if (on && ready && start) setView({ target: [start[0], start[1]], zoom: start[2] });
	}, [on, ready, start, setView]);

	const layers = useMemo(
		() =>
			on && box
				? [
						new PolygonLayer({
							id: 'probe',
							data: [{ polygon: corners(box) }],
							getPolygon: (one) => one.polygon,
							filled: false,
							stroked: true,
							getLineColor: [255, 0, 0, 255],
							getLineWidth: 4,
							lineWidthUnits: 'pixels'
						})
					]
				: [],
		[on, box]
	);
	const onClick = useCallback((point) => {
		setClick(point);
		return false; // vizarr goes on with the click: a well of a plate still opens
	}, []);

	if (!on) return null;
	const panel = createElement(
		'output',
		{
			'data-testid': 'probe',
			'data-view': JSON.stringify(view),
			'data-hover': JSON.stringify(hover),
			'data-click': JSON.stringify(click),
			'data-bounds': JSON.stringify(info?.imageBounds ?? null),
			style: {
				position: 'absolute',
				right: 8,
				bottom: 8,
				zIndex: 2,
				padding: '4px 8px',
				borderRadius: 6,
				background: 'rgba(0, 0, 0, 0.72)',
				color: '#fff',
				font: '12px ui-monospace, monospace',
				pointerEvents: 'none'
			}
		},
		`pointer ${place(hover)} · click ${place(click)} · zoom ${view ? view.zoom.toFixed(2) : '–'}`
	);
	return { layers, onClick, onHover: setHover, panel };
}
