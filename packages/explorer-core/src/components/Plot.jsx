// An element that one plot of src/lib/plots draws into, again when its data changes.
import { useEffect, useRef } from 'react';
import { clearPlot } from '../lib/plots/index.js';

// `stamp` names the answer of the engine that `data` comes from: once drawn, it is on
// the element, so a test knows that the plot shows that answer.
export default function Plot({ draw, data, options, testId, stamp, height = 360 }) {
	const element = useRef(null);
	const latest = useRef(options);
	latest.current = options;
	useEffect(() => () => clearPlot(element.current), []);
	useEffect(() => {
		if (!data || !element.current) return;
		// The callbacks read the options of the last render, not of the first.
		const handlers = Object.fromEntries(
			Object.entries(options).map(([key, value]) => [key, typeof value === 'function' ? (...args) => latest.current[key](...args) : value])
		);
		draw(element.current, data, handlers).then(() => {
			if (element.current) element.current.dataset.stamp = String(stamp);
		});
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [data, draw, stamp, ...Object.values(options).filter((value) => typeof value !== 'function')]);
	return <div ref={element} className="plot" data-testid={testId} style={{ height }} />;
}
