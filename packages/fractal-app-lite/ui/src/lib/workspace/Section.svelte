<script>
	// One part of an editor, with a title that folds it. The browser keeps which
	// parts are folded, for every step and every project.
	import { layout, set } from '../stores/layout.svelte.js';

	// `name`: the key of the part. `summary`: a few words beside the title.
	// `folded`: how the part starts when the user never chose.
	let { name, title, summary = '', folded = false, children } = $props();

	const closed = $derived(layout.folds?.[name] ?? folded);
	const toggle = () => set('folds', { ...(layout.folds || {}), [name]: !closed });
</script>

<section class="part" data-testid="section-{name}">
	<button class="head" aria-expanded={!closed} onclick={toggle}>
		<span class="caret">{closed ? '▸' : '▾'}</span>
		<span class="title">{title}</span>
		{#if summary}<span class="muted small summary">{summary}</span>{/if}
	</button>
	{#if !closed}
		<div class="body">{@render children()}</div>
	{/if}
</section>

<style>
	.part {
		display: flex;
		flex-direction: column;
		gap: 6px;
		border-top: 1px solid var(--line);
		padding-top: 6px;
	}
	.head {
		display: flex;
		align-items: baseline;
		gap: 6px;
		border: none;
		background: none;
		padding: 2px 0;
		text-align: left;
		border-radius: 4px;
	}
	.title {
		font-size: var(--text-md);
		font-weight: var(--weight-bold);
		color: var(--ink-2);
	}
	.head:hover .title {
		color: var(--ink);
	}
	.caret {
		width: 12px;
		color: var(--muted);
	}
	.summary {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.body {
		display: flex;
		flex-direction: column;
		gap: 8px;
		padding: 0 0 6px 18px;
	}
</style>
