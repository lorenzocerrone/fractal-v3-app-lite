<script>
	// Who made a row of the history (a run, a version, a comparison): an agent with its
	// mark, a person with no mark ("you"), the copy of a run with its word. `author`:
	// as the server says it. Any other attribute goes on the word.
	import { authorMark } from '../versions/versions.js';
	import AgentMark from './AgentMark.svelte';

	let { author, ...rest } = $props();
	const mark = $derived(authorMark(author));
</script>

{#if mark.kind === 'agent'}
	<AgentMark name={mark.label} title={mark.title} {...rest} />
{:else}
	<span class="by" title={mark.title} data-kind={mark.kind} {...rest}>{mark.label}</span>
{/if}

<style>
	.by {
		color: var(--ink);
		white-space: nowrap;
	}
</style>
