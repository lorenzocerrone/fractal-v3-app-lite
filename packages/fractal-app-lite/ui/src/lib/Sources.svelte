<script>
	// The sources of the workflow: named lists of outputs of steps, that an entry of
	// `from` names. A rename changes each entry that names it.
	import { STEP } from './words.js';
	import Entries from './Entries.svelte';
	import { fail } from './stores/page.svelte.js';
	import { flow, edited, replace } from './stores/workflow.svelte.js';
	import { uniqueId } from './workflow/newStep.js';
	import { renameSource, uses } from './workflow/refs.js';

	const names = $derived(Object.keys(flow.draft.sources || {}));
	let refused = $state(null); // { name, uses }

	function add() {
		flow.draft.sources ??= {};
		flow.draft.sources[uniqueId('source', names)] = [];
		edited();
	}

	function rename(old, name) {
		try {
			replace(renameSource($state.snapshot(flow.draft), old, name.trim()).workflow);
		} catch (error) {
			fail(error);
		}
	}

	function remove(name) {
		const found = uses($state.snapshot(flow.draft), 'source', name);
		if (found.length) {
			refused = { name, uses: found };
			return;
		}
		delete flow.draft.sources[name];
		edited();
	}
</script>

<div class="named" data-testid="sources">
	{#each names as name (name)}
		<div class="one">
			<div class="row">
				<input
					class="mono name"
					aria-label="name of the source"
					value={name}
					onchange={(event) => rename(name, event.target.value)}
				/>
				<span class="grow"></span>
				<button class="quiet" onclick={() => remove(name)} title={STEP.removeSource} aria-label={STEP.removeSource}>×</button>
			</div>
			<Entries entries={flow.draft.sources[name]} before={flow.draft.steps.length} only="step" />
			{#if flow.draft.sources[name].length === 0}
				<div class="muted small">A source has at least one entry.</div>
			{/if}
		</div>
	{/each}
	{#if refused}
		<div class="notice warn small">
			The source {refused.name} is named in {refused.uses.length} places: {refused.uses.join('; ')}.
			<button class="quiet" onclick={() => (refused = null)}>×</button>
		</div>
	{/if}
	<button class="quiet small" onclick={add}>+ source</button>
</div>

<style>
	.named {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	.one {
		display: flex;
		flex-direction: column;
		gap: 4px;
		padding-left: 8px;
		border-left: 3px solid var(--accent-soft);
	}
	.name {
		width: 160px;
	}
</style>
