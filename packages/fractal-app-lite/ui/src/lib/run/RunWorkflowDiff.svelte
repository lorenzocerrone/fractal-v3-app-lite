<script>
	// The workflow that a run used: the server keeps a copy with each run. The page
	// says how many changes there are since, and the count opens the Changes view
	// between the run and the workflow of now, with its list, its graph and the way
	// back (`centre/ChangesView.svelte`).
	import { ACTIONS, RUN_WORKFLOW, VERSIONS, HISTORY } from '../words.js';
	import { select } from '../stores/selection.svelte.js';
	import { flow } from '../stores/workflow.svelte.js';
	import { showChanges, runVersion } from '../versions/versions.js';
	import { diff } from '../workflow/diff.js';
	import { normal } from '../workflow/normal.js';
	import LinkButton from './LinkButton.svelte';

	let { run } = $props();

	const copy = $derived(run.workflow ?? null);
	// From the run to now: what the user changed after the run.
	const changes = $derived(copy && flow.draft ? diff(copy, $state.snapshot(flow.draft)) : []);

	function exportFile() {
		const link = document.createElement('a');
		link.href = URL.createObjectURL(new Blob([JSON.stringify(normal(copy), null, 2)], { type: 'application/json' }));
		link.download = `${run.dataset}-run-${run.number}-workflow.json`;
		link.click();
		URL.revokeObjectURL(link.href);
	}
</script>

{#if copy}
	<div class="copy row" data-testid="run-workflow">
		<span class="cap">{RUN_WORKFLOW.title}</span>
		{#if changes.length === 0}
			<span class="chip ok" data-testid="run-workflow-same">{VERSIONS.same}</span>
		{:else}
			<LinkButton
				title={HISTORY.openChanges}
				data-testid="run-workflow-changes"
				data-count={changes.length}
				onclick={() => select(showChanges(runVersion(run.run)), { link: true })}
				>{VERSIONS.changes(changes.length)}</LinkButton
			>
		{/if}
		<span class="grow"></span>
		<button class="quiet" title={RUN_WORKFLOW.exportTitle} onclick={exportFile}>{ACTIONS.export}</button>
	</div>
{/if}

<style>
	.copy {
		gap: 8px;
	}
</style>
