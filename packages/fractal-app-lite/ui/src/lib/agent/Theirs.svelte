<script>
	// Another wrote the workflow while an edit of the page was not saved: the page
	// keeps both, saves nothing, and the person chooses. "Take theirs" puts their
	// workflow in the page, with the draft one undo away; "Keep mine" saves the
	// draft over theirs.
	import { fail } from '../stores/page.svelte.js';
	import { flow, takeTheirs, keepMine } from '../stores/workflow.svelte.js';
	import { writeWords } from './words.js';

	const theirs = $derived(flow.theirs);
	const agent = $derived(theirs?.author?.kind === 'agent' ? theirs.author.name : null);
	// What their workflow changes in the draft of the page.
	const changes = $derived(theirs ? writeWords($state.snapshot(flow.draft), $state.snapshot(theirs.workflow)) : null);
</script>

{#if theirs}
	<div class="notice warn row theirs" role="alert" data-testid="theirs" data-author={agent ?? ''}>
		<span class="grow">
			<b>{agent ? `${agent} changed the workflow` : 'The workflow changed in another window'}</b>
			while you were editing. Nothing is saved until you choose.
			{#if changes}
				<span class="small" title={changes.title || null}>Theirs: {changes.text}.</span>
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
