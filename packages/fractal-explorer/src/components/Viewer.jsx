// The image of an object in vizarr (`@biongff/vizarr`): its label on, the camera on the
// object, and a box around it. The page loads this file on the first click on a point,
// so vizarr, Material UI and deck.gl are in no other part of the explorer.
//
// As the vizarr window of the app (packages/fractal-app-lite/ui/src/lib/viewer/vizarr/):
// the camera goes in through `viewState` once the image is fitted; the box is a deck.gl
// layer (`../lib/viewer/deck.js`); vizarr starts with each label off, so the viewer
// clicks the box of the label in its menu.
import { Vizarr } from '@biongff/vizarr';
import { useEffect, useMemo, useRef, useState } from 'react';
import { fileUrl, readJson } from '../lib/catalogue/http.js';
import { around, cameraOn, levelZero, outline, planeOf, roiBox } from '../lib/locate.js';
import { openOne } from '../lib/tables/index.js';
import { PolygonLayer } from '../lib/viewer/deck.js';

const LABEL_WAIT = 8000; // a label that vizarr did not list by then is not there
const YELLOW = [255, 255, 0, 255];
const ROI_COLUMNS = ['x_micrometer', 'y_micrometer', 'len_x_micrometer', 'len_y_micrometer'];
const ROI_Z = ['z_micrometer', 'len_z_micrometer'];

/** The text of vizarr's switch of a label: the app's `labelSwitch`. */
const labelSwitch = (name) => `Toggle label ${name}`;

/**
 * @param {{ source: string, image: string, label: string | null, value: any,
 *   box: { x: number, y: number, lenX: number, lenY: number } | null,
 *   masking: { path: string, format: string, attributes: Record<string, any>, indexKey: string | null } | null }} props
 * `box` is the box from the centroid of the row; `masking`, a masking ROI table of the
 * label in the image, whose row of `value` is the box when it has one. With `object`
 * false, the viewer shows an image and no object (the tree).
 */
export default function Viewer({ source, image, label, value, box: guessed, masking, object = true }) {
	const element = useRef(null);
	const [info, setInfo] = useState(null); // what vizarr says of itself
	const [view, setView] = useState(null); // the camera, as vizarr reports it
	const [wanted, setWanted] = useState(undefined); // the camera the viewer asks for
	const [labelState, setLabelState] = useState(label ? 'waiting' : 'none');
	const [roi, setRoi] = useState({ box: null, state: masking ? 'reading' : 'none', error: '' });

	const sources = useMemo(() => [fileUrl(source, image)], [source, image]);

	// The box of the object in the masking ROI table, when the image has one.
	useEffect(() => {
		if (!masking) return;
		let gone = false;
		const index = masking.indexKey ?? 'label';
		openOne(source, masking)
			.then((table) => table.read([index, ...ROI_COLUMNS, ...ROI_Z.filter((name) => table.columns.some((one) => one.name === name))]))
			.then(
				(rows) => !gone && setRoi({ box: roiBox(rows, index, value), state: 'read', error: '' }),
				(problem) => !gone && setRoi({ box: null, state: 'error', error: problem.message })
			);
		return () => {
			gone = true;
		};
	}, [source, masking, value]);

	const box = roi.box ?? (roi.state === 'reading' ? null : guessed);
	const from = roi.box ? 'masking' : box ? 'centroid' : 'none';

	// The camera on the object, once vizarr has fitted the image and the box is known.
	const size = info?.viewport ?? null;
	const ready = Boolean(info?.imageBounds) && info?.isLoading === false && size !== null && roi.state !== 'reading';
	const placed = useRef('');
	const boxText = box ? JSON.stringify(box) : '';
	useEffect(() => {
		if (!ready || !box || placed.current === boxText) return;
		placed.current = boxText;
		setWanted(cameraOn(around(box), size));
	}, [ready, box, boxText, size]);

	// The plane of the object, in an image with z: vizarr starts on the first one.
	const [image0, setImage0] = useState(null);
	useEffect(() => {
		let gone = false;
		readJson(source, `${image}/zarr.json`).then(
			(document) => !gone && setImage0(levelZero(document.attributes)),
			() => {}
		);
		return () => {
			gone = true;
		};
	}, [source, image]);
	const plane = image0 && info?.zInfo ? planeOf(box, image0, info.zInfo.zMax + 1) : null;
	useEffect(() => {
		if (ready && plane !== null && info.zInfo.zValue !== plane) info.setZSlice(plane);
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [ready, plane]);

	const layers = useMemo(
		() =>
			box && box.lenX > 0
				? [
						new PolygonLayer({
							id: 'explorer-object',
							data: [box],
							getPolygon: outline,
							filled: false,
							stroked: true,
							getLineColor: YELLOW,
							getLineWidth: 2,
							lineWidthUnits: 'pixels'
						})
					]
				: [],
		// eslint-disable-next-line react-hooks/exhaustive-deps
		[boxText]
	);

	// The label on: the box with its name in vizarr's menu, clicked one time.
	useEffect(() => {
		if (!label || !element.current) return;
		return whenThere(
			element.current,
			(where) => [...where.querySelectorAll('input[type="checkbox"]')].find((one) => one.getAttribute('aria-label') === labelSwitch(label)),
			(found) => {
				if (found && !found.checked) found.click();
				setLabelState(found ? 'on' : 'missing');
			}
		);
	}, [label, sources]);

	// Then vizarr's panel closes, so that the image has the whole viewer, which is half
	// the width of the page beside the scatter: its button `>` opens it again.
	const [panel, setPanel] = useState('open');
	useEffect(() => {
		if (labelState === 'waiting' || !element.current) return;
		return whenThere(
			element.current,
			(where) => where.querySelector('button[aria-label="Collapse spatial controls"]'),
			(found) => {
				found?.click();
				setPanel(found ? 'closed' : 'open');
			}
		);
	}, [labelState]);

	return (
		<div className="viewer-wrap">
			<div
				ref={element}
				className="viewer"
				data-testid="viewer"
				data-image={image}
				data-label={labelState}
				data-panel={panel}
				data-from={from}
				data-box={boxText}
				data-view={view ? JSON.stringify(view) : ''}
				data-size={size ? JSON.stringify(size) : ''}
				data-loaded={String(Boolean(info?.imageBounds) && info?.isLoading === false)}
				data-plane={info?.zInfo ? String(info.zInfo.zValue) : ''}
			>
				<Vizarr
					sources={sources}
					viewState={wanted}
					onViewStateChange={setView}
					onViewerStateChange={setInfo}
					additionalLayers={layers}
				/>
			</div>
			<p className="small muted" data-testid="viewer-note">
				{object && from === 'masking' && 'The box: the row of the object in the masking ROI table of the image.'}
				{object && from === 'centroid' && 'The box: the centroid of the object, and a circle of its area.'}
				{object && from === 'none' && roi.state !== 'reading' && 'The table has no centroid and the image no masking ROI table of this label: the whole image.'}
				{label && labelState === 'missing' && ` The viewer did not find the label ${label}.`}
				{roi.error && ` The masking ROI table could not be read: ${roi.error}`}
			</p>
		</div>
	);
}

/**
 * Wait for an element of vizarr to be in `where`, then call `then` with it, one time; or
 * with null when it is not there after LABEL_WAIT. Answers the function that stops.
 */
function whenThere(where, find, then) {
	let done = false;
	const finish = (found) => {
		done = true;
		watch.disconnect();
		clearTimeout(late);
		then(found);
	};
	const look = () => {
		if (done) return;
		const found = find(where);
		if (found) finish(found);
	};
	const watch = new MutationObserver(look);
	watch.observe(where, { childList: true, subtree: true });
	const late = setTimeout(() => !done && finish(null), LABEL_WAIT);
	look();
	return () => {
		done = true;
		watch.disconnect();
		clearTimeout(late);
	};
}
