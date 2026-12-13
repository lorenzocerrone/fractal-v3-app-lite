<script>
	// The description of a parameter or of a task, as a tooltip: a small "i" beside
	// the name, which shows the text under the pointer, and keeps it on a click until
	// a second click, Escape or a click elsewhere. The keyboard reaches the "i": Enter
	// and Space are its click.
	//
	// `text`: the description. `label`: what the "i" says to a reader of the screen.
	// `name`: the parameter, for a test. Any other attribute goes on the "i".
	let { text, label, name = null, ...rest } = $props();

	let pinned = $state(false);
	let hovered = $state(false);
	let root = $state();
	const open = $derived(pinned || hovered);
	const id = `about-${Math.random().toString(36).slice(2, 10)}`;

	function outside(event) {
		if (pinned && root && !root.contains(event.target)) pinned = false;
	}

	function onkeydown(event) {
		if (event.key === 'Escape' && open) {
			event.stopPropagation();
			pinned = false;
			hovered = false;
		}
	}
</script>

<svelte:window onpointerdown={outside} />

<span
	class="about"
	bind:this={root}
	role="presentation"
	onmouseenter={() => (hovered = true)}
	onmouseleave={() => (hovered = false)}
>
	<button
		type="button"
		class="i"
		aria-label={label}
		aria-expanded={pinned}
		aria-describedby={open ? id : null}
		data-testid="about"
		data-name={name}
		data-state={open ? 'open' : 'closed'}
		onclick={() => (pinned = !pinned)}
		{onkeydown}
		{...rest}>i</button
	>
	{#if open}
		<span class="tip" role="tooltip" {id} data-testid="about-text" data-name={name}><span class="box">{text}</span></span>
	{/if}
</span>

<style>
	.about {
		position: relative;
		display: inline-flex;
		vertical-align: middle;
	}
	.i {
		position: relative;
		flex: none;
		width: 14px;
		height: 14px;
		padding: 0;
		border: 1px solid var(--edge);
		border-radius: 50%;
		background: var(--card);
		display: inline-flex;
		align-items: center;
		justify-content: center;
		font-size: 9.5px;
		font-weight: var(--weight-bold);
		line-height: 1;
		color: var(--muted);
		cursor: pointer;
	}
	/* A larger target than the mark: 6 px around it take the pointer too. */
	.i::before {
		content: '';
		position: absolute;
		inset: -6px;
	}
	.i:hover,
	.i[aria-expanded='true'] {
		border-color: var(--ink);
		color: var(--ink);
	}
	/* The text, 6 px under the mark: the gap is the padding of the tooltip, inside
	   the element that follows the pointer, so the pointer can go to the text. */
	.tip {
		position: absolute;
		top: 100%;
		left: -6px;
		z-index: 30;
		padding-top: 6px;
	}
	.box {
		display: block;
		width: max-content;
		max-width: 320px;
		padding: 7px 10px;
		border: 1px solid var(--edge);
		border-radius: var(--radius);
		background: var(--card);
		box-shadow: 0 6px 20px rgb(0 0 0 / 0.1);
		color: var(--ink);
		font-family: inherit;
		font-size: var(--text-sm);
		font-weight: var(--weight-normal);
		line-height: 1.45;
		white-space: normal;
		text-align: left;
	}
</style>
