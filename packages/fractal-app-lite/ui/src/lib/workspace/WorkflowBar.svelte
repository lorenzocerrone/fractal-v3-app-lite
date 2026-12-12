<script>
	// What belongs to the whole workflow, above the editor of a step: its filters,
	// its sources, and the workflow as a file. Export gives the JSON of the
	// specification; import takes one after a check by the server.
	import { api } from '../api.js';
	import { layout, set } from '../stores/layout.svelte.js';
	import { page, path, fail } from '../stores/page.svelte.js';
	import { flow, replace } from '../stores/workflow.svelte.js';
	import Filters from '../Filters.svelte';
	import Sources from '../Sources.svelte';
	import { Menu } from '../ui/index.js';
	import { WORKFLOW_BAR, ACTIONS } from '../words.js';

	const toggle = (panel) => set('panel', layout.panel === panel ? null : panel);

	let picker;
	let importing = $state(null); // { name, workflow, check, error }

	function exportFile() {
		const text = JSON.stringify($state.snapshot(flow.draft), null, 2);
		const link = document.createElement('a');
		link.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
		link.download = `${page.name}-workflow.json`;
		link.click();
		URL.revokeObjectURL(link.href);
	}

	async function read(event) {
		const file = event.target.files?.[0];
		event.target.value = '';
		if (!file) return;
		let workflow;
		try {
			workflow = JSON.parse(await file.text());
		} catch (error) {
			importing = { name: file.name, workflow: null, check: [], error: `not JSON: ${error.message}` };
			return;
		}
		try {
			const answer = await api.post(path('/preview'), { workflow });
			importing = { name: file.name, workflow, check: answer.check || [], error: answer.error || null };
		} catch (error) {
			fail(error);
		}
	}

	// The workflow as a file: the actions that a person uses seldom, in a menu.
	const fileItems = $derived([
		{ label: WORKFLOW_BAR.export, title: WORKFLOW_BAR.exportTitle, onselect: exportFile, testid: 'workflow-export' },
		{ label: WORKFLOW_BAR.import, title: WORKFLOW_BAR.importTitle, onselect: () => picker.click(), testid: 'workflow-import' }
	]);

	function use() {
		replace(importing.workflow);
		importing = null;
	}
</script>

<div class="row bar" data-testid="workflow-bar">
	<button
		class="tab"
		class:on={layout.panel === 'filters'}
		aria-expanded={layout.panel === 'filters'}
		title={WORKFLOW_BAR.filtersTitle}
		data-testid="workflow-filters"
		onclick={() => toggle('filters')}>{WORKFLOW_BAR.filters} · {Object.keys(flow.draft.filters || {}).length}</button
	>
	<button
		class="tab"
		class:on={layout.panel === 'sources'}
		aria-expanded={layout.panel === 'sources'}
		title={WORKFLOW_BAR.sourcesTitle}
		data-testid="workflow-sources"
		onclick={() => toggle('sources')}>{WORKFLOW_BAR.sources} · {Object.keys(flow.draft.sources || {}).length}</button
	>
	<span class="grow"></span>
	<Menu items={fileItems} label={WORKFLOW_BAR.menu} data-testid="workflow-menu" />
	<input
		type="file"
		accept="application/json,.json"
		bind:this={picker}
		onchange={read}
		hidden
		data-testid="import-file"
	/>
</div>
{#if layout.panel === 'filters'}
	<section class="card"><Filters /></section>
{:else if layout.panel === 'sources'}
	<section class="card"><Sources /></section>
{/if}
{#if importing}
	<section class="card" data-testid="import">
		<div class="row">
			<h3>Import {importing.name}</h3>
			<span class="grow"></span>
			<button class="quiet" onclick={() => (importing = null)}>{ACTIONS.cancel}</button>
		</div>
		{#if importing.error}
			<div class="notice small">{importing.error}</div>
		{:else}
			{#each importing.check as reason}<div class="notice warn small">{reason}</div>{/each}
			{#if !importing.check.length}<div class="notice ok small">The workflow is ready for a run.</div>{/if}
		{/if}
		{#if importing.workflow}
			<div class="row">
				<span class="muted small"
					>{(importing.workflow.steps || []).length} steps. It takes the place of the workflow, and undo brings
					it back.</span
				>
				<span class="grow"></span>
				<button class="primary" onclick={use}>Use it</button>
			</div>
		{/if}
	</section>
{/if}

<style>
	.bar {
		gap: 4px;
	}
	.tab {
		border: none;
		background: none;
		padding: 2px 8px;
		border-radius: 6px;
		color: var(--muted);
	}
	.tab.on {
		background: var(--accent-soft);
		color: var(--accent);
		font-weight: var(--weight-bold);
	}
</style>
