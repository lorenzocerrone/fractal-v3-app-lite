<script>
	// The question before a run that deletes nodes which no job creates again.
	let { refs, onconfirm, oncancel } = $props();

	const SHOWN = 200;
	let dialog;
	let confirmed = false;

	$effect(() => {
		dialog.showModal();
	});

	function confirm() {
		confirmed = true;
		dialog.close();
		onconfirm();
	}
</script>

<dialog bind:this={dialog} onclose={() => !confirmed && oncancel()} data-testid="run-confirm">
	<h3>This run deletes {refs.length} {refs.length === 1 ? 'node' : 'nodes'}</h3>
	<p class="muted">
		The workflow no longer requires them, and no job of the run creates them again. Their data is removed
		from the disk.
	</p>
	<div class="mono refs">
		{#each refs.slice(0, SHOWN) as ref}<div>{ref.path}{ref.id ? ` · ${ref.id}` : ''}</div>{/each}
		{#if refs.length > SHOWN}<div>… and {refs.length - SHOWN} more</div>{/if}
	</div>
	<div class="row">
		<span class="grow"></span>
		<button onclick={() => dialog.close()}>Cancel</button>
		<button class="danger" onclick={confirm}>Run, and delete {refs.length} {refs.length === 1 ? 'node' : 'nodes'}</button>
	</div>
</dialog>

<style>
	dialog {
		border: 1px solid var(--line);
		border-radius: 10px;
		padding: 16px;
		width: min(560px, 90vw);
		color: var(--ink);
		box-shadow: 0 12px 40px rgb(0 0 0 / 18%);
	}
	dialog::backdrop {
		background: rgb(0 0 0 / 25%);
	}
	p {
		margin: 6px 0 10px;
	}
	.refs {
		max-height: 40vh;
		overflow: auto;
		background: var(--page);
		border-radius: 6px;
		padding: 8px;
		margin-bottom: 12px;
	}
</style>
