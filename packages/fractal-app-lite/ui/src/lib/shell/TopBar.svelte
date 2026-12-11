<script>
	// The bar of every page: the places of the application, and the project on the page.
	import { page as route } from '$app/state';
	import { catalog } from '$lib/stores/catalog.svelte.js';
	import { page } from '$lib/stores/page.svelte.js';
	import { flow, dirty, undo, redo } from '$lib/stores/workflow.svelte.js';
	import EditProject from '$lib/projects/EditProject.svelte';
	import RunButton from '$lib/run/RunButton.svelte';
	import Activity from './Activity.svelte';
	import { BAR } from '../words.js';

	const at = (place) => route.url.pathname === place || route.url.pathname.startsWith(`${place}/`);
	// The project on the page: its title is what a person reads, and its name is
	// the name of its dataset.
	const record = $derived(catalog.datasets.find((one) => one.name === page.name));
	const title = $derived(record?.project?.title ?? page.name);
	let editing = $state(false);
</script>

<header class="bar">
	<a class="brand" href="/projects">Fractal <span class="muted">v3 lite</span></a>
	<nav class="row">
		<a class="tab" class:on={at('/projects')} href="/projects">Projects</a>
		<a class="tab" class:on={at('/tasks')} href="/tasks">Tasks</a>
	</nav>
	{#if page.name}
		<span class="muted">▸</span>
		<button class="project" title={BAR.projectTitle} disabled={!record} onclick={() => (editing = true)}>
			{#if title !== page.name}<span class="name" data-testid="project-title">{title}</span>{/if}
			<span class={title !== page.name ? 'mono muted' : 'name'} data-testid="project-name">{page.name}</span>
		</button>
		{#if flow.draft}
			<span class="muted small" data-testid="saved" data-saving={flow.saving || dirty()}
				>{flow.saving || dirty() ? BAR.saving : BAR.saved}</span
			>
			<span class="history">
				<button class="quiet" disabled={!flow.undo} onclick={undo} aria-label="undo" title={BAR.undoTitle}>↶</button>
				<button class="quiet" disabled={!flow.redo} onclick={redo} aria-label="redo" title={BAR.redoTitle}>↷</button>
			</span>
		{/if}
	{/if}
	<span class="grow"></span>
	<Activity />
	{#if page.name && flow.draft}
		{#if page.busy}<span class="chip accent" data-testid="busy">{page.busy}…</span>{/if}
		<RunButton />
	{/if}
</header>
{#if editing && record}
	<EditProject {record} onclose={() => (editing = false)} />
{/if}

<style>
	.bar {
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 0 16px;
		height: 42px;
		flex: none;
		background: var(--card);
		border-bottom: 1px solid var(--line);
	}
	.history {
		display: flex;
		gap: 0;
	}
	.history button {
		padding: 2px 6px;
		font-size: 15px;
		line-height: 1;
	}
	.brand {
		font-size: var(--text-lg);
		font-weight: var(--weight-bold);
		color: var(--ink);
		text-decoration: none;
		margin-right: 6px;
	}
	nav {
		gap: 2px;
	}
	.tab {
		padding: 4px 10px;
		border-radius: 6px;
		color: var(--muted);
		text-decoration: none;
	}
	.tab:hover {
		color: var(--ink);
	}
	.tab.on {
		background: var(--accent-soft);
		color: var(--accent);
		font-weight: var(--weight-bold);
	}
	.name {
		font-size: var(--text-lg);
		font-weight: var(--weight-bold);
	}
	.project {
		display: flex;
		align-items: baseline;
		gap: 8px;
		border-color: transparent;
		background: none;
		padding: 2px 6px;
		max-width: 46vw;
		overflow: hidden;
		white-space: nowrap;
	}
	.project:disabled {
		opacity: 1;
	}
</style>
