// A panel that floats over the page: fixed to the window, so it stays in sight while
// the page scrolls. Its title bar moves it; its corner sizes it (CSS `resize`); a button
// folds it to its title bar, another closes it. Where it is, its size and whether it is
// folded are kept in the browser (localStorage), and kept inside the window.
import { useCallback, useEffect, useRef, useState } from 'react';

const MARGIN = 12;
const LEAST = { width: 320, height: 240 };

const read = (key) => {
	try {
		return JSON.parse(localStorage.getItem(key) ?? 'null');
	} catch {
		return null;
	}
};

/** A box inside the window, no smaller than LEAST when the window allows it. */
function inside({ left, top, width, height }) {
	const w = Math.max(Math.min(width, window.innerWidth - 2 * MARGIN), Math.min(LEAST.width, window.innerWidth - 2 * MARGIN));
	const h = Math.max(Math.min(height, window.innerHeight - 2 * MARGIN), Math.min(LEAST.height, window.innerHeight - 2 * MARGIN));
	return {
		width: w,
		height: h,
		left: Math.min(Math.max(MARGIN, left), window.innerWidth - w - MARGIN),
		top: Math.min(Math.max(MARGIN, top), window.innerHeight - h - MARGIN)
	};
}

/** At first: the corner at the bottom right, 600 × 560, or less in a small window. */
function first() {
	const width = Math.min(600, window.innerWidth - 2 * MARGIN);
	const height = Math.min(560, window.innerHeight - 2 * MARGIN);
	return { width, height, left: window.innerWidth - width - 2 * MARGIN, top: window.innerHeight - height - 2 * MARGIN };
}

export default function Floating({ title, actions = null, onClose, children, storageKey = 'fractal-explorer.floating', testId }) {
	const element = useRef(null);
	const [box, setBox] = useState(() => {
		const kept = read(storageKey);
		return inside(kept?.width ? kept : first());
	});
	const [folded, setFolded] = useState(() => Boolean(read(storageKey)?.folded));

	useEffect(() => {
		localStorage.setItem(storageKey, JSON.stringify({ ...box, folded }));
	}, [box, folded, storageKey]);

	// A smaller window keeps the panel inside it.
	useEffect(() => {
		const fit = () => setBox((now) => inside(now));
		window.addEventListener('resize', fit);
		return () => window.removeEventListener('resize', fit);
	}, []);

	// The size the user gives it with the corner.
	useEffect(() => {
		if (folded || !element.current) return;
		const watch = new ResizeObserver(() => {
			const { offsetWidth: width, offsetHeight: height } = element.current;
			setBox((now) => (Math.abs(now.width - width) < 1 && Math.abs(now.height - height) < 1 ? now : inside({ ...now, width, height })));
		});
		watch.observe(element.current);
		return () => watch.disconnect();
	}, [folded]);

	// The title bar moves it; not its buttons.
	const drag = useCallback((event) => {
		if (event.button !== 0 || event.target.closest('button, a, select, input')) return;
		event.preventDefault();
		const start = { x: event.clientX, y: event.clientY };
		const from = { ...box };
		const handle = event.currentTarget;
		handle.setPointerCapture(event.pointerId);
		const move = (next) => setBox((now) => ({ ...inside({ ...now, left: from.left + next.clientX - start.x, top: from.top + next.clientY - start.y }), width: now.width, height: now.height }));
		const stop = () => {
			handle.removeEventListener('pointermove', move);
			handle.removeEventListener('pointerup', stop);
			handle.removeEventListener('pointercancel', stop);
		};
		handle.addEventListener('pointermove', move);
		handle.addEventListener('pointerup', stop);
		handle.addEventListener('pointercancel', stop);
	}, [box]);

	return (
		<aside
			ref={element}
			className={folded ? 'floating folded' : 'floating'}
			style={{ left: box.left, top: box.top, width: box.width, height: folded ? undefined : box.height }}
			data-testid={testId}
			data-folded={String(folded)}
			aria-label={typeof title === 'string' ? title : undefined}
		>
			<header className="floating-head" onPointerDown={drag} data-testid="floating-handle" title="Drag to move">
				<div className="floating-title">{title}</div>
				{actions}
				<button
					type="button"
					className="floating-button"
					onClick={() => setFolded((now) => !now)}
					aria-pressed={folded}
					aria-label={folded ? 'Unfold' : 'Fold to the title bar'}
					title={folded ? 'Unfold' : 'Fold to the title bar'}
					data-testid="floating-fold"
				>
					{folded ? '▢' : '–'}
				</button>
				<button type="button" className="floating-button" onClick={onClose} aria-label="Close" title="Close" data-testid="object-close">
					×
				</button>
			</header>
			{/* Folded, the body stays: vizarr keeps its image, and unfolds at once. */}
			<div className="floating-body" style={folded ? { display: 'none' } : undefined}>
				{children}
			</div>
		</aside>
	);
}
