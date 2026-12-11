// The part of the window of the viewer that is React: the component `Vizarr` of
// `@biongff/vizarr`, and what the plugins add to it. The page of the window is
// Svelte, and loads this file only there, so React, Material UI and deck.gl are
// in no other page of the application.
import { Vizarr } from '@biongff/vizarr';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { cameraOnAll } from '../geometry.js';
import { labelSwitch } from '../window.js';
import { plugins } from './plugins.js';

const LABEL_WAIT = 8000; // a label that vizarr did not list by then is not there
// The text that vizarr gives to the button that folds its menu. As for the box of a
// label (`labelSwitch`), vizarr has no word to start with the menu folded.
const FOLD_MENU = 'Collapse spatial controls';

/** The list of the last render while its parts are the same: vizarr then draws nothing again. */
function useSame(list) {
	const kept = useRef(list);
	if (kept.current.length !== list.length || kept.current.some((one, at) => one !== list[at])) {
		kept.current = list;
	}
	return kept.current;
}

/** The last of two values to change: the camera that the window asked for, or the one that the page gave. */
function useLast(one, other) {
	const kept = useRef({ one, other, last: other ?? one });
	const now = kept.current;
	if (one !== now.one) Object.assign(now, { one, last: one });
	if (other !== now.other) Object.assign(now, { other, last: other });
	return now.last;
}

/**
 * Look in `box` for a part that vizarr puts there when it is ready: `find()` answers
 * it, or nothing. `then(part)` is called with it, one time; `late()` when it is not
 * there after `LABEL_WAIT`. Answers the function that stops looking.
 */
function whenThere(box, find, then, late = null) {
	let done = false;
	const stop = () => {
		done = true;
		watch.disconnect();
		clearTimeout(timer);
	};
	const look = () => {
		if (done) return;
		const found = find();
		if (!found) return;
		stop();
		then(found);
	};
	const watch = new MutationObserver(look);
	watch.observe(box, { childList: true, subtree: true });
	const timer = setTimeout(() => {
		if (done) return;
		stop();
		late?.();
	}, LABEL_WAIT);
	look();
	return stop;
}

function Window({
	box,
	context,
	label = null,
	labelOn = true,
	menu = true,
	view: given = undefined,
	onView = null,
	onLabel = null,
	onSource = null
}) {
	const [info, setInfo] = useState(null); // what vizarr says of itself
	const [view, setView] = useState(null); // the camera, as vizarr reports it
	const [wanted, setWanted] = useState(undefined); // the camera that a plugin asked for
	const camera = useLast(wanted, given);

	const full = useMemo(() => ({ ...context, info, view, setView: setWanted }), [context, info, view]);
	// Each plugin is a hook, called in the order of the list on each render.
	const parts = plugins.map((use) => use(full)).filter(Boolean);

	const layers = useSame(parts.flatMap((part) => part.layers ?? []));
	const calls = useRef(parts);
	calls.current = parts;
	const onClick = useCallback((point) => calls.current.some((part) => part.onClick?.(point) === true), []);
	const onHover = useCallback((point) => calls.current.forEach((part) => part.onHover?.(point)), []);
	const cursor = parts.find((part) => part.cursor)?.cursor;

	// A click on a well of a plate goes into the well: the window says what it shows.
	const showing = info?.sourceUrl;
	useEffect(() => {
		if (showing) onSource?.(showing);
	}, [showing, onSource]);

	// vizarr starts with each label off, and has no word for another start. The box
	// that turns a label on is in its menu, with a text that names the label: the
	// window clicks it when vizarr has put it there, and again when the page asks
	// for the label off or on.
	useEffect(() => {
		if (!label) return;
		return whenThere(
			box,
			() =>
				[...box.querySelectorAll('input[type="checkbox"]')].find(
					(one) => one.getAttribute('aria-label') === labelSwitch(label)
				),
			(found) => {
				onLabel?.(labelOn ? 'on' : 'off');
				if (found.checked !== labelOn) found.click();
			},
			() => onLabel?.('missing')
		);
	}, [box, label, labelOn, onLabel]);

	// The menu of vizarr starts open, over a third of a viewer that has half of a
	// page. With `menu` false the window folds it, with the button of vizarr.
	useEffect(() => {
		if (menu) return;
		return whenThere(
			box,
			() => box.querySelector(`button[aria-label="${FOLD_MENU}"]`),
			(found) => found.click()
		);
	}, [box, menu]);

	// vizarr fits the image to the part of the viewer beside its menu, when the
	// image is there. With the menu folded, the window fits it to the whole viewer,
	// one time, after vizarr did. The page hears of no camera before that one: the
	// first camera of a viewer with `menu` false is this fit.
	const fitted = useRef(menu);
	const bounds = info?.imageBounds ?? null;
	const size = info?.viewport ?? null;
	const ready = bounds !== null && size !== null && info?.isLoading === false;
	useEffect(() => {
		if (fitted.current || !ready) return;
		fitted.current = true;
		const all = cameraOnAll(bounds, size);
		if (all) setWanted(all);
	}, [ready, bounds, size]);

	const tell = useRef(onView);
	tell.current = onView;
	const told = useCallback((now) => {
		setView(now);
		if (fitted.current) tell.current?.(now);
	}, []);

	return (
		<Vizarr
			sources={context.sources}
			viewState={camera}
			onViewStateChange={told}
			onViewerStateChange={setInfo}
			additionalLayers={layers}
			onPluginClick={onClick}
			onPluginHover={onHover}
			pluginCursor={cursor}
		>
			{parts.map((part, at) => part.panel && <div key={at}>{part.panel}</div>)}
		</Vizarr>
	);
}

/**
 * Show vizarr in `box`, on the node at the address `source`, for a page that goes on
 * talking to it: two viewers of one page, whose cameras move together
 * (`lib/compare`).
 * `label`: the name of a label of the image to show from the start.
 * `labelOn`: false turns that label off; true, as at the start, on.
 * `onLabel('on' | 'off' | 'missing')`: what came of it.
 * `onSource(address)`: what vizarr shows, which changes when the user goes into a
 * well of a plate.
 * `query`, `setQuery({ key: value or null })`: the words of the address of the page
 * that the plugins read, and how they change them with no new load of the viewer.
 * `menu`: false folds the menu of vizarr at the start, and fits the image to the
 * whole viewer.
 * `view`: a camera `{ target: [x, y], zoom }` to move to. vizarr takes a camera when
 * it is another object than the one before, whatever its numbers.
 * `onView(camera)`: the camera, each time vizarr comes to another one: after a move
 * of the person, and after a `view` of the page, which it tells back.
 * Answers `{ update, unmount }`: `update({ view, labelOn })` changes these two, and
 * `unmount()` takes vizarr away again.
 */
export function viewer(box, { dataset, node, source, files, query = new URLSearchParams(), setQuery = () => {}, ...rest }) {
	const context = { dataset, node, source, files, query, setQuery, sources: [source] };
	const root = createRoot(box);
	let more = rest;
	const draw = () => root.render(<Window box={box} context={context} {...more} />);
	draw();
	return {
		update(changes) {
			more = { ...more, ...changes };
			draw();
		},
		unmount: () => root.unmount()
	};
}

/**
 * Show vizarr in `box`, as `viewer` does, for a page that only shows it: the window
 * of the viewer. Answers the function that takes vizarr away again.
 */
export function mount(box, options) {
	return viewer(box, options).unmount;
}
