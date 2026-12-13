<script>
	// Another wrote the workflow while an edit of the page was not saved: the page
	// keeps both, saves nothing, and the person chooses. "Take theirs" puts their
	// workflow in the page, with the draft one undo away; "Keep mine" saves the
	// draft over theirs. The draft lives in the page only, so the workspace lets
	// nobody leave the project before the choice: `held` says that it stopped one.
	// An agent has its mark (step A1).
	import { fail } from '../stores/page.svelte.js';
	import { flow, takeTheirs, keepMine } from '../stores/workflow.svelte.js';
	import { writeWords } from './words.js';
	import AgentMark from './AgentMark.svelte';

	let { held = false } = $props();

	const theirs = $derived(flow.theirs);
	const agent = $derived(theirs?.author?.kind === 'agent' ? theirs.author.name : null);
	// What they did: from the workflow that the page last saved to theirs. The
	// edits of the person are no part of it.
	const changes = $derived(theirs && flow.saved ? writeWords(JSON.parse(flow.saved), $state.snapshot(theirs.workflow)) : null);
</script>

{#if theirs}
	<div class="notice warn row theirs" role="alert" data-testid="theirs" data-author={agent ?? ''} data-held={held}>
		<span class="grow">
			{#if agent}<AgentMark name={agent} /> <b>changed the workflow</b>{:else}<b>The workflow changed in another window</b>{/if}
			while you were editing. Nothing is saved until you choose.
			{#if changes}
				<span class="small" data-testid="theirs-changes" title={changes.title || null}>Theirs: {changes.text}.</span>
			{/if}
			{#if held}
				<b data-testid="theirs-held">Choose before you leave: your edits are in this page only.</b>
			{/if}
		</span>
		<button data-testid="take-theirs" onclick={takeTheirs}>Take theirs</button>
		<button data-testid="keep-mine" onclick={() => keepMine().catch(fail)}>Keep mine</button>
	</div>
{/if}

<style>
	.theirs {
		flex: none;
		gap: 8px;
		margin: 8px 12px 0;
	}
</style>
