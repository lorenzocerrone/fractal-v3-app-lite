<script>
	// The bar of every page: the places of the application, and the project on the page,
	// with the button of an agent that did something in it.
	import { page as route } from '$app/state';
	import { catalog } from '$lib/stores/catalog.svelte.js';
	import { page } from '$lib/stores/page.svelte.js';
	import { flow, dirty, undo, redo } from '$lib/stores/workflow.svelte.js';
	import EditProject from '$lib/projects/EditProject.svelte';
	import RunButton from '$lib/run/RunButton.svelte';
	import Activity from './Activity.svelte';
	import AgentButton from '../agent/AgentButton.svelte';
	import { BAR } from '../words.js';

	const at = (place) => route.url.pathname === place || route.url.pathname.startsWith(`${place}/`);
	// The project on the page: its title is what a person reads, and its name is
	// the name of its dataset.
	const record = $derived(catalog.datasets.find((one) => one.name === page.name));
	const title = $derived(record?.project?.title ?? page.name);
	let editing = $state(false);
</script>

<header class="bar">
	<!-- The logo of Fractal is the file of fractal-web (`src/lib/assets/fractal-logo-small.png`). -->
	<a class="brand" href="/projects"
		><img src="/fractal-logo-small.png" alt="" width="23" height="30" /><span class="word">Fractal</span>
		<span class="version">v3 lite</span></a
	>
	<nav class="row">
		<a class="tab" class:on={at('/projects')} aria-current={at('/projects') ? 'page' : undefined} href="/projects">Projects</a>
		<a class="tab" class:on={at('/tasks')} aria-current={at('/tasks') ? 'page' : undefined} href="/tasks">Tasks</a>
	</nav>
	{#if page.name}
		<span class="crumb" aria-hidden="true">›</span>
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
	<AgentButton />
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
		gap: 12px;
		padding: 0 20px;
		height: 52px;
		flex: none;
		background: var(--card);
		border-bottom: 1px solid var(--line);
	}
	/* In a narrow window the name of the project and the button of an agent give
	   way; the places of the application stay whole while there is room for them,
	   and under 800 px they wrap, so that the Run button stays whole. */
	@media (min-width: 800px) {
		.brand,
		nav {
			flex: none;
		}
	}
	/* Under 800 px the places come closer, so that the bar holds in the fonts of
	   another system too, which are wider. */
	@media (max-width: 799px) {
		.bar {
			gap: 6px;
			padding: 0 12px;
		}
	}
	.history {
		display: flex;
		gap: 0;
	}
	.history button {
		padding: 2px 5px;
		font-size: 16px;
		line-height: 1;
	}
	.brand {
		display: flex;
		align-items: center;
		gap: 9px;
		color: var(--ink);
		text-decoration: none;
		margin-right: 8px;
	}
	.brand img {
		display: block;
		height: 30px;
		width: auto;
	}
	.word {
		font-size: 17px;
		font-weight: var(--weight-title);
		letter-spacing: -0.01em;
	}
	.version {
		font-size: var(--text-xs);
		font-weight: var(--weight-normal);
		color: var(--muted);
	}
	nav {
		gap: 12px;
	}
	/* The places: soft links; the place of the page is dark. */
	.tab {
		color: var(--muted);
		font-weight: var(--weight-medium);
	}
	.tab:hover {
		color: var(--ink);
	}
	.tab.on {
		color: var(--ink);
		font-weight: var(--weight-bold);
	}
	.crumb {
		color: var(--edge);
	}
	.name {
		font-size: var(--text-lg);
		font-weight: var(--weight-title);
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
	.project:hover:not(:disabled) {
		border-color: var(--edge);
	}
	.project:disabled {
		opacity: 1;
	}
</style>
