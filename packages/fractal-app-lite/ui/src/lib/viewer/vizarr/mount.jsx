// The part of the window of the viewer that is React: the component `Vizarr` of
// `@biongff/vizarr`, and what the plugins add to it. The page of the window is
// Svelte, and loads this file only there, so React, Material UI and deck.gl are
// in no other page of the application.
import { Vizarr } from '@biongff/vizarr';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { labelSwitch } from '../window.js';
import { plugins } from './plugins.js';

const LABEL_WAIT = 8000; // a label that vizarr did not list by then is not there

/** The list of the last render while its parts are the same: vizarr then draws nothing again. */
function useSame(list) {
	const kept = useRef(list);
	if (kept.current.length !== list.length || kept.current.some((one, at) => one !== list[at])) {
		kept.current = list;
	}
	return kept.current;
}

function Window({ box, context, label, onLabel, onSource }) {
	const [info, setInfo] = useState(null); // what vizarr says of itself
	const [view, setView] = useState(null); // the camera, as vizarr reports it
	const [wanted, setWanted] = useState(undefined); // the camera that a plugin asked for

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
	// window clicks it, one time, when vizarr has put it there.
	useEffect(() => {
		if (!label) return;
		let done = false;
		const find = () => {
			if (done) return;
			const found = [...box.querySelectorAll('input[type="checkbox"]')].find(
				(one) => one.getAttribute('aria-label') === labelSwitch(label)
			);
			if (!found) return;
			finish('on');
			if (!found.checked) found.click();
		};
		const finish = (state) => {
			done = true;
			watch.disconnect();
			clearTimeout(late);
			onLabel?.(state);
		};
		const watch = new MutationObserver(find);
		watch.observe(box, { childList: true, subtree: true });
		const late = setTimeout(() => !done && finish('missing'), LABEL_WAIT);
		find();
		return () => {
			done = true;
			watch.disconnect();
			clearTimeout(late);
		};
	}, [box, label, onLabel]);

	return (
		<Vizarr
			sources={context.sources}
			viewState={wanted}
			onViewStateChange={setView}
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
 * Show vizarr in `box`, on the node at the address `source`.
 * `label`: the name of a label of the image to show from the start.
 * `onLabel('on' | 'missing')`: what came of it.
 * `onSource(address)`: what vizarr shows, which changes when the user goes into a
 * well of a plate.
 * `setQuery({ key: value or null })`: change words of the address of the window, with
 * no new load of the viewer.
 * Answers the function that takes vizarr away again.
 */
export function mount(
	box,
	{ dataset, node, source, files, query, setQuery = () => {}, label = null, onLabel = null, onSource = null }
) {
	const context = { dataset, node, source, files, query, setQuery, sources: [source] };
	const root = createRoot(box);
	root.render(<Window box={box} context={context} label={label} onLabel={onLabel} onSource={onSource} />);
	return () => root.unmount();
}
