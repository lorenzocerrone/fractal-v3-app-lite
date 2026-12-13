<script>
	// The comparisons that wait for the choice of the person, in the status line (boards
	// R and T9): an agent asked which of two results is the better one, or a person
	// opened one. One that waits says who asks, and "Open" shows it in the centre;
	// several say how many, and "Open" shows the history, which lists them. The page
	// never opens one by itself. "Later" puts them aside: a comparison that is opened
	// after it is offered again. A comparison that comes is said in the polite status
	// region of the status line (`onsay`).
	import { untrack } from 'svelte';
	import LinkButton from '../run/LinkButton.svelte';
	import AgentMark from '../agent/AgentMark.svelte';
	import { page } from '../stores/page.svelte.js';
	import { inCentre, select } from '../stores/selection.svelte.js';
	import { ASKS, COMPARISON } from '../words.js';
	import { asks, putAside } from './store.svelte.js';
	import { offer } from './versions.js';

	// `onsay(text)`: say a comparison that comes, in the status region.
	let { onsay = () => {} } = $props();

	const found = $derived(page.name ? offer(asks.open, asks.aside) : null);
	const one = $derived(found?.ids.length === 1 ? asks.open.find((comparison) => comparison.id === found.ids[0]) : null);
	const asker = $derived(one?.author?.kind === 'agent' ? one.author.name || null : null);
	const centre = $derived(inCentre());
	const shown = $derived(one ? centre.kind === 'comparison' && centre.id === one.id : centre.kind === 'history');

	// The comparisons that waited and were said, for the dataset on the page: a new id
	// is said, one time.
	let seen = { name: null, ids: new Set() };
	$effect(() => {
		const [name, open] = [page.name, asks.open];
		untrack(() => {
			if (seen.name !== name) seen = { name, ids: new Set() };
			const fresh = open.filter((one) => one.state === 'open' && !seen.ids.has(one.id));
			for (const one of fresh) seen.ids.add(one.id);
			if (fresh.length === 1) {
				const [one] = fresh;
				onsay(COMPARISON.asks(one.author?.kind === 'agent' ? one.author.name || null : null, one.question));
			} else if (fresh.length > 1) onsay(COMPARISON.newMany(fresh.length));
		});
	});

	const open = () => select(one ? { show: 'comparison', comparison: one.id } : { show: 'history' }, { link: true });
</script>

{#if found}
	<span class="offer" data-testid="compare-offer" data-ids={found.ids.join(' ')} title={found.title || null}>
		{#if asker}<AgentMark name={asker} data-testid="compare-asker" /><span aria-hidden="true">·</span>{/if}
		<span>{one ? COMPARISON.waits : COMPARISON.waitsMany(found.ids.length)}</span>
		<LinkButton
			class={shown ? 'in-centre' : ''}
			aria-current={shown ? 'true' : undefined}
			title={one ? COMPARISON.openTitle : COMPARISON.openManyTitle}
			data-testid="compare-open"
			onclick={open}>{ASKS.open}</LinkButton
		>
		<LinkButton class="later" title={ASKS.laterTitle} data-testid="compare-later" onclick={() => putAside(found.ids)}>{ASKS.later}</LinkButton>
	</span>
{/if}

<style>
	.offer {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-width: 0;
		color: var(--muted);
	}
	.offer > :global(*) {
		flex: none;
	}
	.offer :global(.in-centre) {
		text-decoration-color: var(--ink);
	}
	.offer :global(.later) {
		font-weight: var(--weight-normal);
		color: var(--muted);
	}
</style>
