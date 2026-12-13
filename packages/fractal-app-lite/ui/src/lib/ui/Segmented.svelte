<script>
	// A segmented control: a short choice, all its options in view, one of them on.
	// For a short enum, and for the lenses of a pane ("Next run · Inputs · Outputs ·
	// Run 3"). A group of radio buttons for the keyboard: Tab enters on the option
	// that is on, the arrows move the choice.
	//
	// `options`: a list of `{ value, label, title?, disabled? }`. `value`: the one on,
	// bindable. `onchange(value)`: after a choice. `label`: what the choice is about,
	// for a reader of the screen. Any other attribute (a `data-testid`) goes on the
	// group; each option has `data-value`.
	let { options, value = $bindable(), onchange = undefined, label, size = 'md', ...rest } = $props();

	let group = $state();

	function choose(option) {
		if (option.disabled || option.value === value) return;
		value = option.value;
		onchange?.(option.value);
	}

	function key(event) {
		const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
		const open = options.filter((option) => !option.disabled);
		if (!step && event.key !== 'Home' && event.key !== 'End') return;
		if (!open.length) return;
		event.preventDefault();
		const at = open.findIndex((option) => option.value === value);
		// With no option on, the arrows start from the first or the last.
		const next =
			event.key === 'Home' || (at < 0 && step > 0)
				? open[0]
				: event.key === 'End' || at < 0
					? open.at(-1)
					: open[(at + step + open.length) % open.length];
		choose(next);
		group?.querySelector(`[data-index="${options.indexOf(next)}"]`)?.focus();
	}
</script>

<div class="segmented {size}" role="radiogroup" aria-label={label} bind:this={group} onkeydown={key} {...rest}>
	{#each options as option, index (option.value)}
		{@const on = option.value === value}
		<button
			type="button"
			role="radio"
			aria-checked={on}
			class:on
			tabindex={on || (value === undefined && index === 0) ? 0 : -1}
			disabled={option.disabled}
			title={option.title}
			data-value={option.value}
			data-index={index}
			onclick={() => choose(option)}>{option.label}</button
		>
	{/each}
</div>

<style>
	/* The options side by side in one outline: the one that is on has the fill of a
	   band and bold words, the others soft words. */
	.segmented {
		display: inline-flex;
		border-radius: var(--radius);
		background: var(--card);
		border: 1px solid var(--edge);
		overflow: hidden;
	}
	button {
		border: none;
		border-radius: 0;
		background: none;
		padding: 2px 10px;
		color: var(--muted);
		white-space: nowrap;
	}
	button + button {
		border-left: 1px solid var(--edge);
	}
	.sm button {
		font-size: var(--text-sm);
		padding: 1px 8px;
	}
	button:hover:not(:disabled):not(.on) {
		color: var(--ink);
		background: var(--band);
	}
	button.on {
		background: var(--band);
		color: var(--ink);
		font-weight: var(--weight-bold);
	}
	/* The ring of the keyboard, inside the outline that clips. */
	button:focus-visible {
		outline-offset: -2px;
	}
</style>
