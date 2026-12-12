<script>
	// The rename of the id of a step or of a scan: the page lists each reference
	// that changes before the user confirms it. One change of the undo.
	import { ACTIONS } from './words.js';
	import { flow, replace } from './stores/workflow.svelte.js';
	import { renameId } from './workflow/refs.js';

	let { kind, id, onrenamed = () => {} } = $props(); // kind: 'step' or 'scan'

	let renaming = $state(null); // the new id while the user writes it
	const rename = $derived.by(() => {
		if (renaming === null || renaming.trim() === id) return { changed: [], error: null };
		try {
			return { ...renameId($state.snapshot(flow.draft), kind, id, renaming.trim()), error: null };
		} catch (error) {
			return { changed: [], error: error.message };
		}
	});

	function apply() {
		if (rename.error || !rename.workflow) return;
		const next = renaming.trim();
		replace(rename.workflow);
		renaming = null;
		onrenamed(next);
	}
</script>

{#if renaming === null}
	<span class="muted">ID <span class="mono">{id}</span></span>
	<button class="quiet small" onclick={() => (renaming = id)}>{ACTIONS.rename}</button>
{:else}
	<label class="row">ID <input class="mono" aria-label="new id" bind:value={renaming} size="14" /></label>
	<button class="small" disabled={Boolean(rename.error) || renaming.trim() === id} onclick={apply}>Rename</button>
	<button class="quiet small" onclick={() => (renaming = null)}>{ACTIONS.cancel}</button>
	{#if renaming.trim() !== id}
		<div class="notice small {rename.error ? 'warn' : 'ok'} what" data-testid="rename">
			{#if rename.error}{rename.error}{:else if rename.changed.length}The rename changes {rename.changed.length}
				{rename.changed.length === 1 ? 'reference' : 'references'}:
				<ul>
					{#each rename.changed as place}<li class="mono">{place}</li>{/each}
				</ul>
			{:else}No step names this {kind}.{/if}
		</div>
	{/if}
{/if}

<style>
	.what {
		flex-basis: 100%;
	}
</style>
