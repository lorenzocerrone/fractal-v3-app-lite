<script>
	import { onMount } from 'svelte';
	import { app, start, select, createDemo, registerDataset, dirty } from '$lib/app.svelte.js';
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
	const lastRun = $derived(app.runs[0]);
</script>

<header class="bar">
	<h1>Fractal <span class="muted">v3 lite</span></h1>
	{#if app.datasets.length}
		<select value={app.name} onchange={(event) => select(event.target.value)} aria-label="dataset">
			{#each app.datasets as one}<option>{one.name}</option>{/each}
		</select>
	{/if}
	<button class="quiet" onclick={() => (adding = !adding)}>+ dataset</button>
	{#if app.name}
		<nav class="row">
			{#each TABS as [id, label]}
				<button class="tab" class:on={app.tab === id} onclick={() => (app.tab = id)}>{label}</button>
			{/each}
		</nav>
	{/if}
	<span class="grow"></span>
	{#if app.name}
		{#if app.busy}<span class="chip accent">{app.busy}…</span>{/if}
		{#if lastRun && !app.busy}
			<span class="chip" title="the last run">run {lastRun.number} · {lastRun.state}</span>
		{/if}
		<span class="muted small">{app.saving || dirty() ? 'saving…' : 'saved'}</span>
	{/if}
</header>

<main>
	{#if app.error}
		<div class="notice row">
			<span class="grow">{app.error}</span>
			<button class="quiet" onclick={() => (app.error = null)}>×</button>
		</div>
	{/if}

	{#if adding || (app.ready && !app.name)}
		<section class="card start">
			<h2>{app.datasets.length ? 'Add a dataset' : 'Start with a dataset'}</h2>
			<div class="row">
				<button class="primary" disabled={Boolean(app.working)} onclick={() => createDemo().then(() => (adding = false))}
					>{app.working === 'demo' ? 'Creating…' : 'Create the demo dataset'}</button
				>
				<span class="muted"
					>Synthetic raw data of a small plate, the example task package and a workflow with four steps.</span
				>
			</div>
			<div class="muted small">Or register a folder: an empty folder, or a dataset of Fractal (OME-Zarr 0.5).</div>
			<div class="row">
				<input placeholder="name" bind:value={name} />
				<input class="grow" placeholder="/absolute/folder" bind:value={folder} />
				<button disabled={!name.trim() || !folder.trim() || Boolean(app.working)} onclick={register}>Register</button>
				{#if app.name}<button class="quiet" onclick={() => (adding = false)}>cancel</button>{/if}
			</div>
		</section>
	{/if}

	{#if app.name && app.draft}
		{#if app.tab === 'workflow'}
			<Workflow />
		{:else if app.tab === 'dataset'}
			<Dataset />
		{:else if app.tab === 'runs'}
			<Runs />
		{:else}
			<Tasks />
		{/if}
	{:else if !app.ready}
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
