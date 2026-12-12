<script>
	// The workflow that a run used: the server keeps a copy with each run. The page
	// says what changed since, and can bring the copy back as the workflow.
	import { ACTIONS, RUN_WORKFLOW, VERSIONS } from '../words.js';
	import { fail } from '../stores/page.svelte.js';
	import { select } from '../stores/selection.svelte.js';
	import { flow, replace, saveNow } from '../stores/workflow.svelte.js';
	import { diff } from '../workflow/diff.js';
	import { normal } from '../workflow/normal.js';

	let { run } = $props();

	let open = $state(false);
	const copy = $derived(run.workflow ?? null);
	// From the run to now: what the user changed after the run.
	const changes = $derived(copy && flow.draft ? diff(copy, $state.snapshot(flow.draft)) : []);
	const inDraft = (one) =>
		one.change !== 'removed' && (one.kind === 'step' || one.kind === 'scan');

	// The copy takes the place of the workflow, as one change that undo takes back.
	async function restore() {
		replace(normal(copy));
		try {
			await saveNow();
		} catch (error) {
			fail(error);
		}
	}

	function exportFile() {
		const link = document.createElement('a');
		link.href = URL.createObjectURL(new Blob([JSON.stringify(normal(copy), null, 2)], { type: 'application/json' }));
		link.download = `${run.dataset}-run-${run.number}-workflow.json`;
		link.click();
		URL.revokeObjectURL(link.href);
	}
</script>

{#if copy}
	<div class="copy" data-testid="run-workflow">
		<div class="row">
			<span class="cap">{RUN_WORKFLOW.title}</span>
			{#if changes.length === 0}
				<span class="chip ok" data-testid="run-workflow-same">{VERSIONS.same}</span>
			{:else}
				<button class="chip warn pick" aria-expanded={open} data-testid="run-workflow-changes" onclick={() => (open = !open)}
					>{open ? '▾' : '▸'} {VERSIONS.changes(changes.length)}</button
				>
			{/if}
			<span class="grow"></span>
			<button class="quiet" title={RUN_WORKFLOW.exportTitle} onclick={exportFile}>{ACTIONS.export}</button>
			{#if changes.length}
				<button
					title="The workflow of this run takes the place of the workflow. Undo brings yours back."
					onclick={restore}>Restore this workflow</button
				>
			{/if}
		</div>
		{#if changes.length && open}
			<div class="changes">
				{#each changes as one}
					<div class="change">
						<span class="chip {one.change === 'added' ? 'accent' : one.change === 'removed' ? 'refuse' : 'warn'}"
							>{one.change}</span
						>
						<span class="muted">{one.kind}</span>
						{#if inDraft(one)}
							<button class="link" title={RUN_WORKFLOW.showIt} onclick={() => select({ step: one.id }, { link: true })}
								>{one.name}</button
							>
						{:else}
							<b>{one.name}</b>
						{/if}
						{#if one.change === 'added'}<span class="muted small">{RUN_WORKFLOW.notInRun}</span>{/if}
						{#if one.change === 'removed'}<span class="muted small">{RUN_WORKFLOW.notNow}</span>{/if}
						{#each one.parts as part}
							<div class="part small">
								<span class="muted">{part.what}</span>
								<span class="mono before">{part.before}</span>
								<span class="muted">→</span>
								<span class="mono">{part.after}</span>
							</div>
						{/each}
					</div>
				{/each}
			</div>
		{/if}
	</div>
{/if}

<style>
	.copy {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}
	.pick {
		cursor: pointer;
	}
	.changes {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}
	.change {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 6px;
	}
	.part {
		flex-basis: 100%;
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		padding-left: 24px;
		overflow-wrap: anywhere;
	}
	.before {
		color: var(--muted);
		text-decoration: line-through;
	}
	.link {
		border: none;
		background: none;
		padding: 0;
		color: var(--accent);
		font-weight: 600;
		cursor: pointer;
	}
	.link:hover {
		text-decoration: underline;
	}
</style>
