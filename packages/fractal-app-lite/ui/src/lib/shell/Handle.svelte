<script>
	// The line between two panes: a drag or the arrow keys change the size of one.
	// `onmove` gets the move in pixels: to the right, or down.
	let { vertical = true, label, onmove } = $props();

	let dragging = $state(false);
	let last = 0;

	const at = (event) => (vertical ? event.clientX : event.clientY);

	function down(event) {
		dragging = true;
		last = at(event);
		event.currentTarget.setPointerCapture(event.pointerId);
		event.preventDefault();
	}

	function move(event) {
		if (!dragging) return;
		const now = at(event);
		if (now !== last) onmove(now - last);
		last = now;
	}

	function keys(event) {
		const step = event.shiftKey ? 48 : 12;
		const less = vertical ? 'ArrowLeft' : 'ArrowUp';
		const more = vertical ? 'ArrowRight' : 'ArrowDown';
		if (event.key === less) onmove(-step);
		else if (event.key === more) onmove(step);
		else return;
		event.preventDefault();
	}
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div
	class="handle"
	class:vertical
	class:dragging
	role="separator"
	aria-orientation={vertical ? 'vertical' : 'horizontal'}
	aria-label={label}
	tabindex="0"
	onpointerdown={down}
	onpointermove={move}
	onpointerup={() => (dragging = false)}
	onpointercancel={() => (dragging = false)}
	onkeydown={keys}
></div>

<style>
	.handle {
		flex: none;
		background: var(--line);
		height: 1px;
		position: relative;
		cursor: row-resize;
		touch-action: none;
		z-index: 1;
	}
	.handle.vertical {
		height: auto;
		width: 1px;
		cursor: col-resize;
	}
	/* The line is thin, and the place to take it is wider. */
	.handle::after {
		content: '';
		position: absolute;
		inset: -3px 0;
	}
	.handle.vertical::after {
		inset: 0 -3px;
	}
	.handle:hover,
	.handle.dragging,
	.handle:focus-visible {
		background: var(--accent);
		outline: none;
	}
	.handle:hover::after,
	.handle.dragging::after,
	.handle:focus-visible::after {
		background: var(--accent);
		opacity: 0.25;
	}
</style>
