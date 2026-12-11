<script>
	// A comparison waits for the choice of the person: an agent asked which of two
	// results is the better one. The page offers to open it, and the person can put
	// it aside; a comparison that is opened after it is offered again.
	import { page } from '../stores/page.svelte.js';
	import { ASKS } from '../words.js';
	import { asks, putAside } from './store.svelte.js';
	import { offer } from './versions.js';

	const found = $derived(page.name ? offer(page.name, asks.open, asks.aside) : null);
</script>

{#if found}
	<div class="notice row offer" role="status" data-testid="compare-offer" data-ids={found.ids.join(' ')}>
		<span class="grow">
			<b>{found.text}</b>
			{#if found.question}<span data-testid="compare-question">: {found.question}</span>{/if}
		</span>
		<a class="button" href={found.href} data-testid="compare-open" title={found.title || null}>{ASKS.open}</a>
		<button class="quiet" title={ASKS.laterTitle} data-testid="compare-later" onclick={() => putAside(found.ids)}
			>{ASKS.later}</button
		>
	</div>
{/if}

<style>
	.offer {
		flex: none;
		gap: 8px;
		margin: 8px 12px 0;
		background: var(--accent-soft);
		color: var(--ink);
	}
</style>
