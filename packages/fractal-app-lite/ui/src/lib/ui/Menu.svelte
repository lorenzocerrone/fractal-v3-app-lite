<script>
	// A menu behind a button, the `⋯` of a pane: the actions that are not used often.
	// It opens with a click or the arrow down, and closes with a choice, Escape, or a
	// click elsewhere; the arrows move in it.
	//
	// `items`: a list of `{ label, onselect, title?, disabled?, danger?, testid? }`,
	// and `'-'` for a line between groups. `label`: what the button says to a reader
	// of the screen. `trigger`: the text of the button. `align`: the side of the
	// button that the menu keeps to, when the window has room for it; else the other.
	// Any other attribute (a `data-testid`) goes on the button.
	import { tick } from 'svelte';

	let { items, label, trigger = '⋯', align = 'right', ...rest } = $props();

	let open = $state(false);
	let side = $state(align);
	let root = $state();
	let list = $state();

	const entries = () => [...(list?.querySelectorAll('[role="menuitem"]:not(:disabled)') || [])];

	async function show(focus = 'first') {
		side = align;
		open = true;
		await tick();
		const box = list?.getBoundingClientRect();
		if (box && side === 'right' && box.left < 0) side = 'left';
		else if (box && side === 'left' && box.right > window.innerWidth) side = 'right';
		const all = entries();
		(focus === 'last' ? all.at(-1) : all[0])?.focus();
	}

	function hide(refocus = true) {
		open = false;
		if (refocus) root?.querySelector('.trigger')?.focus();
	}

	function select(item) {
		if (item.disabled) return;
		hide();
		item.onselect?.();
	}

	function onTrigger(event) {
		if (event.key === 'ArrowDown') {
			event.preventDefault();
			show('first');
		} else if (event.key === 'ArrowUp') {
			event.preventDefault();
			show('last');
		}
	}

	function onList(event) {
		const all = entries();
		const at = all.indexOf(document.activeElement);
		const move = { ArrowDown: 1, ArrowUp: -1 }[event.key];
		if (move) all[(at + move + all.length) % all.length]?.focus();
		else if (event.key === 'Home') all[0]?.focus();
		else if (event.key === 'End') all.at(-1)?.focus();
		else if (event.key === 'Escape') hide();
		else if (event.key === 'Tab') {
			// The focus goes back to the button, and Tab moves on from there.
			hide();
			return;
		} else return;
		event.preventDefault?.();
	}

	function outside(event) {
		if (open && root && !root.contains(event.target)) hide(false);
	}
</script>

<svelte:window onpointerdown={outside} />

<span class="menu" bind:this={root}>
	<button
		type="button"
		class="trigger quiet"
		aria-label={label}
		title={label}
		aria-haspopup="menu"
		aria-expanded={open}
		onclick={() => (open ? hide() : show())}
		onkeydown={onTrigger}
		{...rest}>{trigger}</button
	>
	{#if open}
		<div class="list {side}" role="menu" aria-label={label} bind:this={list} onkeydown={onList} tabindex="-1">
			{#each items as item, index (index)}
				{#if item === '-'}
					<div class="line" role="separator"></div>
				{:else}
					<button
						type="button"
						role="menuitem"
						class:danger={item.danger}
						disabled={item.disabled}
						title={item.title}
						data-testid={item.testid}
						onclick={() => select(item)}>{item.label}</button
					>
				{/if}
			{/each}
		</div>
	{/if}
</span>

<style>
	.menu {
		position: relative;
		display: inline-flex;
	}
	.trigger {
		font-size: var(--text-lg);
		line-height: 1;
		padding: 2px 6px;
	}
	.list {
		position: absolute;
		top: calc(100% + 4px);
		z-index: 20;
		min-width: 180px;
		display: flex;
		flex-direction: column;
		padding: 4px;
		background: var(--card);
		border: 1px solid var(--line);
		border-radius: var(--radius-lg);
		box-shadow: 0 6px 20px rgb(0 0 0 / 0.1);
	}
	.list.right {
		right: 0;
	}
	.list.left {
		left: 0;
	}
	.list:focus {
		outline: none;
	}
	[role='menuitem'] {
		border: none;
		background: none;
		text-align: left;
		border-radius: var(--radius-sm);
		padding: 4px 10px;
		white-space: nowrap;
	}
	[role='menuitem']:hover:not(:disabled),
	[role='menuitem']:focus-visible {
		background: var(--page);
		outline: none;
	}
	[role='menuitem'].danger {
		color: var(--state-failed);
	}
	.line {
		height: 1px;
		margin: 4px 2px;
		background: var(--line);
	}
</style>
