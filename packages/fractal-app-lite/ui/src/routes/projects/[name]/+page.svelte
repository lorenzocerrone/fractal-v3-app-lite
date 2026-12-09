<script>
	// One project: its workflow, its dataset and its runs.
	import { untrack } from 'svelte';
	import { page as route } from '$app/state';
	import { enter, leave } from '$lib/stores/live.js';
	import { page } from '$lib/stores/page.svelte.js';
	import { flow, undo, redo } from '$lib/stores/workflow.svelte.js';
	import Workflow from '$lib/Workflow.svelte';
	import Dataset from '$lib/Dataset.svelte';
	import Runs from '$lib/Runs.svelte';

	const TABS = [
		['workflow', 'Workflow'],
		['dataset', 'Dataset'],
		['runs', 'Runs']
	];

	// The address names the project. The page leaves it when the address names
	// another one, and when the user goes to another place.
	$effect(() => {
		const name = route.params.name;
		untrack(() => {
			page.tab = 'workflow';
			enter(name);
		});
		return () => leave();
	});

	// Undo and redo of the workflow, on its tab. A text field keeps its own undo.
	function keys(event) {
		if (page.tab !== 'workflow' || !flow.draft || !(event.metaKey || event.ctrlKey)) return;
		const field = event.target.closest?.('input, textarea, select, [contenteditable]');
		if (field) return;
		const key = event.key.toLowerCase();
		if (key === 'z' && !event.shiftKey) undo();
		else if ((key === 'z' && event.shiftKey) || key === 'y') redo();
		else return;
		event.preventDefault();
	}
</script>

<svelte:window onkeydown={keys} />

<div class="sheet">
	{#if page.missing}
		<section class="card" data-testid="no-project">
			<h2>No project {page.missing}</h2>
			<p class="muted">The application knows no project with this name.</p>
			<a href="/projects">Go to the projects</a>
		</section>
	{:else if page.name && flow.draft}
		<nav class="row" data-testid="project-tabs">
			{#each TABS as [id, label]}
				<button class="tab" class:on={page.tab === id} onclick={() => (page.tab = id)}>{label}</button>
			{/each}
		</nav>
		{#if page.tab === 'workflow'}
			<Workflow />
		{:else if page.tab === 'dataset'}
			<Dataset />
		{:else}
			<Runs />
		{/if}
	{:else}
		<div class="muted">Loading…</div>
	{/if}
</div>

<style>
	nav {
		gap: 2px;
	}
	.tab {
		border: none;
		background: none;
		padding: 4px 10px;
		border-radius: 6px;
		color: var(--muted);
	}
	.tab.on {
		background: var(--accent-soft);
		color: var(--accent);
		font-weight: 600;
	}
</style>
