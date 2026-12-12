<script>
	// A dialog above the page, for one task with a start and an end. Escape and the
	// cross close it.
	import { DIALOG } from '$lib/words.js';

	let { title, onclose, children, footer = null, width = 560, testid = null } = $props();

	let dialog;

	$effect(() => {
		dialog.showModal();
		return () => dialog?.close();
	});
</script>

<dialog bind:this={dialog} {onclose} data-testid={testid} style:width="min({width}px, 94vw)">
	<header class="row">
		<h2>{title}</h2>
		<span class="grow"></span>
		<button class="quiet" aria-label={DIALOG.close} title={DIALOG.close} onclick={() => dialog.close()}>×</button>
	</header>
	<div class="body">{@render children()}</div>
	{#if footer}<footer class="row">{@render footer()}</footer>{/if}
</dialog>

<style>
	dialog {
		border: 1px solid var(--line);
		border-radius: 10px;
		padding: 0;
		color: var(--ink);
		box-shadow: 0 12px 40px rgb(0 0 0 / 18%);
		max-height: 92vh;
	}
	dialog[open] {
		display: flex;
		flex-direction: column;
	}
	dialog::backdrop {
		background: rgb(0 0 0 / 25%);
	}
	header {
		padding: 12px 14px 8px;
		flex: none;
	}
	.body {
		padding: 4px 14px 12px;
		overflow: auto;
		display: flex;
		flex-direction: column;
		gap: 10px;
	}
	footer {
		flex: none;
		padding: 10px 14px;
		border-top: 1px solid var(--line);
		background: var(--page);
		border-radius: 0 0 10px 10px;
	}
</style>
