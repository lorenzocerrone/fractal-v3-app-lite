<script>
	// The colour of a step or a scan, picked by a person: a small button with the
	// colour, and behind it the swatches of the palette and "Automatic" (the colour by
	// the order, or the grey of a scan). The pick is of the project
	// (`stores/colours.svelte.js`). It closes with a pick, Escape, or a click elsewhere.
	import { PALETTE } from '../ui/index.js';
	import { colours, pickColour } from '../stores/colours.svelte.js';
	import { COLOUR_PICK } from '../words.js';

	// `id`: of the step or the scan. `shown`: its colour now, as a CSS value.
	let { id, shown } = $props();

	let open = $state(false);
	let root = $state();
	const picked = $derived(colours.map[id] ?? null);

	function pick(name) {
		open = false;
		root?.querySelector('.trigger')?.focus();
		if (name !== picked) pickColour(id, name);
	}
	const outside = (event) => open && !root?.contains(event.target) && (open = false);
	function key(event) {
		if (event.key !== 'Escape' || !open) return;
		event.stopPropagation();
		open = false;
		root?.querySelector('.trigger')?.focus();
	}
</script>

<svelte:window onclick={outside} />

<!-- svelte-ignore a11y_no_static_element_interactions -->
<span class="pick" bind:this={root} onkeydown={key}>
	<button
		class="quiet trigger"
		aria-haspopup="true"
		aria-expanded={open}
		title={COLOUR_PICK.title}
		data-testid="colour-pick"
		data-colour={picked ?? 'automatic'}
		onclick={() => (open = !open)}><span class="swatch" style:background={shown} aria-hidden="true"></span>{COLOUR_PICK.label}</button
	>
	{#if open}
		<div class="list" role="group" aria-label={COLOUR_PICK.title} data-testid="colour-list">
			<button class="quiet auto" aria-pressed={picked === null} data-colour="automatic" title={COLOUR_PICK.automaticTitle} onclick={() => pick(null)}
				>{COLOUR_PICK.automatic}</button
			>
			<div class="swatches">
				{#each PALETTE as name (name)}
					<button
						class="one"
						aria-pressed={picked === name}
						aria-label={name}
						title={name}
						data-colour={name}
						style:background="var(--palette-{name})"
						onclick={() => pick(name)}
					></button>
				{/each}
			</div>
		</div>
	{/if}
</span>

<style>
	.pick {
		position: relative;
		display: inline-flex;
	}
	.trigger {
		display: inline-flex;
		align-items: center;
		gap: 6px;
	}
	.swatch {
		width: 10px;
		height: 10px;
		border-radius: 2px;
	}
	.list {
		position: absolute;
		top: calc(100% + 4px);
		left: 0;
		z-index: 20;
		display: flex;
		flex-direction: column;
		gap: 8px;
		padding: 8px;
		background: var(--card);
		border: 1px solid var(--edge);
		border-radius: 6px;
		box-shadow: 0 4px 14px rgb(0 0 0 / 12%);
	}
	.auto {
		align-self: flex-start;
	}
	.auto[aria-pressed='true'] {
		font-weight: 600;
	}
	.swatches {
		display: grid;
		grid-template-columns: repeat(5, 20px);
		gap: 6px;
	}
	.one {
		width: 20px;
		height: 20px;
		padding: 0;
		border: none;
		border-radius: 4px;
		cursor: pointer;
	}
	/* The pick of now: a dark ring, as what is selected. */
	.one[aria-pressed='true'] {
		outline: 2px solid var(--ink);
		outline-offset: 1px;
	}
</style>
