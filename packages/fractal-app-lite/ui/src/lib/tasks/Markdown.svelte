<script>
	// A text of a task package, drawn from its blocks: no HTML of the text is used.
	import { blocks } from './markdown.js';

	let { text } = $props();
	const found = $derived(blocks(text));
</script>

{#snippet line(spans)}
	{#each spans as span}
		{#if span.kind === 'code'}<code>{span.text}</code>
		{:else if span.kind === 'b'}<b>{span.text}</b>
		{:else if span.kind === 'i'}<i>{span.text}</i>
		{:else if span.kind === 'a'}<a href={span.href} target="_blank" rel="noreferrer noopener">{span.text}</a>
		{:else}{span.text}{/if}
	{/each}
{/snippet}

<div class="text">
	{#each found as block}
		{#if block.kind === 'code'}
			<pre>{block.text}</pre>
		{:else if block.kind === 'h'}
			<div class="heading">{@render line(block.spans)}</div>
		{:else if block.kind === 'li'}
			<div class="item"><span class="muted">•</span><span>{@render line(block.spans)}</span></div>
		{:else}
			<p>{@render line(block.spans)}</p>
		{/if}
	{/each}
</div>

<style>
	.text {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}
	p {
		margin: 0;
	}
	.heading {
		font-weight: 600;
	}
	.item {
		display: flex;
		gap: 6px;
	}
	code {
		font-family: var(--mono);
		font-size: 12px;
		background: var(--page);
		border-radius: 3px;
		padding: 0 3px;
	}
	pre {
		margin: 0;
	}
</style>
