<script>
	import { onMount } from 'svelte';
	import { createDemo, registerDataset } from '$lib/stores/actions.js';
	import { catalog } from '$lib/stores/catalog.svelte.js';
	import { start, select } from '$lib/stores/live.js';
	import { page } from '$lib/stores/page.svelte.js';
	import { history, showRun, failure } from '$lib/stores/runs.svelte.js';
	import { flow, dirty, undo, redo } from '$lib/stores/workflow.svelte.js';
	import Workflow from '$lib/Workflow.svelte';
	import Dataset from '$lib/Dataset.svelte';
	import Runs from '$lib/Runs.svelte';
	import Tasks from '$lib/Tasks.svelte';

	const TABS = [
		['workflow', 'Workflow'],
		['dataset', 'Dataset'],
		['runs', 'Runs'],
		['tasks', 'Tasks']
	];
	let adding = $state(false);
	let name = $state('');
	let folder = $state('');

	onMount(start);

	async function register() {
		if (await registerDataset(name.trim(), folder.trim())) {
			adding = false;
			name = folder = '';
		}
	}
	const lastRun = $derived(history.runs[0]);
	// The banner of a run that stopped with an error, on every tab, until the user
	// closes it or a new run starts.
	let closed = $state(null);
	const failed = $derived(lastRun?.error && closed !== lastRun.run ? lastRun : null);

	// Undo and redo of the workflow, on its tab. A text field keeps its own undo.
	function keys(event) {
		if (page.tab !== 'workflow' || !(event.metaKey || event.ctrlKey)) return;
		const field = event.target.closest?.('input, textarea, select, [contenteditable]');
		if (field) return;
		const key = event.key.toLowerCase();
		if (key === 'z' && !event.shiftKey) undo();
		else if ((key === 'z' && event.shiftKey) || key === 'y') redo();
		else return;
		event.preventDefault();
	}

	async function openFailed() {
		page.tab = 'runs';
		await showRun(failed.run).catch(() => {});
	}
</script>

<svelte:window onkeydown={keys} />

<header class="bar">
	<h1>Fractal <span class="muted">v3 lite</span></h1>
	{#if catalog.datasets.length}
		<select value={page.name} onchange={(event) => select(event.target.value)} aria-label="dataset">
			{#each catalog.datasets as one}<option>{one.name}</option>{/each}
		</select>
	{/if}
	<button class="quiet" onclick={() => (adding = !adding)}>+ dataset</button>
	{#if page.name}
		<nav class="row">
			{#each TABS as [id, label]}
				<button class="tab" class:on={page.tab === id} onclick={() => (page.tab = id)}>{label}</button>
			{/each}
		</nav>
	{/if}
	<span class="grow"></span>
	{#if page.name}
		{#if page.busy}<span class="chip accent">{page.busy}…</span>{/if}
		{#if lastRun && !page.busy}
			<span class="chip" title="the last run">run {lastRun.number} · {lastRun.state}</span>
		{/if}
		<span class="muted small">{flow.saving || dirty() ? 'saving…' : 'saved'}</span>
	{/if}
</header>

<main>
	{#if failed}
		<div class="notice row" data-testid="run-failed">
			<span class="grow"
				><b>{failure(failed)}</b> in run {failed.number}:
				<span class="mono small">{failed.error.split('\n').at(-1)}</span></span
			>
			<button class="quiet" onclick={openFailed}>open the run</button>
			<button class="quiet" onclick={() => (closed = failed.run)}>×</button>
		</div>
	{/if}
	{#if page.error}
		<div class="notice row">
			<span class="grow">{page.error}</span>
			<button class="quiet" onclick={() => (page.error = null)}>×</button>
		</div>
	{/if}

	{#if adding || (page.ready && !page.name)}
		<section class="card start">
			<h2>{catalog.datasets.length ? 'Add a dataset' : 'Start with a dataset'}</h2>
			<div class="row">
				<button class="primary" disabled={Boolean(page.working)} onclick={() => createDemo().then(() => (adding = false))}
					>{page.working === 'demo' ? 'Creating…' : 'Create the demo dataset'}</button
				>
				<span class="muted"
					>Synthetic raw data of a small plate, the example task package and a workflow with four steps.</span
				>
			</div>
			<div class="muted small">Or register a folder: an empty folder, or a dataset of Fractal (OME-Zarr 0.5).</div>
			<div class="row">
				<input placeholder="name" bind:value={name} />
				<input class="grow" placeholder="/absolute/folder" bind:value={folder} />
				<button disabled={!name.trim() || !folder.trim() || Boolean(page.working)} onclick={register}>Register</button>
				{#if page.name}<button class="quiet" onclick={() => (adding = false)}>cancel</button>{/if}
			</div>
		</section>
	{/if}

	{#if page.name && flow.draft}
		{#if page.tab === 'workflow'}
			<Workflow />
		{:else if page.tab === 'dataset'}
			<Dataset />
		{:else if page.tab === 'runs'}
			<Runs />
		{:else}
			<Tasks />
		{/if}
	{:else if !page.ready}
		<div class="muted">Loading…</div>
	{/if}
</main>

<style>
	.bar {
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 8px 16px;
		background: var(--card);
		border-bottom: 1px solid var(--line);
		position: sticky;
		top: 0;
		z-index: 2;
	}
	h1 {
		font-size: 15px;
		margin-right: 6px;
	}
	nav {
		gap: 2px;
		margin-left: 10px;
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
	main {
		padding: 14px 16px 40px;
		display: flex;
		flex-direction: column;
		gap: 12px;
		max-width: 1500px;
		margin: 0 auto;
	}
	.start {
		display: flex;
		flex-direction: column;
		gap: 10px;
	}
</style>
