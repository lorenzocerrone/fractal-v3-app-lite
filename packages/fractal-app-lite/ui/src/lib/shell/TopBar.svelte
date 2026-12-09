<script>
	// The bar of every page: the places of the application, and the project on the page.
	import { page as route } from '$app/state';
	import { page } from '$lib/stores/page.svelte.js';
	import { history } from '$lib/stores/runs.svelte.js';
	import { flow, dirty } from '$lib/stores/workflow.svelte.js';

	const at = (place) => route.url.pathname === place || route.url.pathname.startsWith(`${place}/`);
	const lastRun = $derived(history.runs[0]);
</script>

<header class="bar">
	<a class="brand" href="/projects">Fractal <span class="muted">v3 lite</span></a>
	<nav class="row">
		<a class="tab" class:on={at('/projects')} href="/projects">Projects</a>
		<a class="tab" class:on={at('/tasks')} href="/tasks">Tasks</a>
	</nav>
	{#if page.name}
		<span class="muted">▸</span>
		<span class="name" data-testid="project-name">{page.name}</span>
		{#if flow.draft}
			<span class="muted small" data-testid="saved">{flow.saving || dirty() ? 'saving…' : 'saved'}</span>
		{/if}
	{/if}
	<span class="grow"></span>
	{#if page.name}
		{#if page.busy}<span class="chip accent">{page.busy}…</span>{/if}
		{#if lastRun && !page.busy}
			<span class="chip" title="the last run">run {lastRun.number} · {lastRun.state}</span>
		{/if}
	{/if}
</header>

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
	.brand {
		font-size: 15px;
		font-weight: 600;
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
		font-weight: 600;
	}
	.name {
		font-weight: 600;
	}
</style>
