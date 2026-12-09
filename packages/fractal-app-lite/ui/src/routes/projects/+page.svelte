<script>
	// The projects: one for each dataset that the application knows, with its workflow
	// and its runs.
	import { goto } from '$app/navigation';
	import { createDemo, registerDataset, removeProject } from '$lib/stores/actions.js';
	import { catalog } from '$lib/stores/catalog.svelte.js';
	import { page } from '$lib/stores/page.svelte.js';

	let adding = $state(false);
	let name = $state('');
	let folder = $state('');
	let removing = $state(null); // the name of the project that the user is about to remove

	const href = (project) => `/projects/${encodeURIComponent(project)}`;
	const tone = { complete: 'ok', incomplete: 'warn', stopped: 'refuse', active: 'accent' };
	const when = (text) => (text ? new Date(text).toLocaleString() : '');

	async function demo() {
		const record = await createDemo();
		if (record) await goto(href(record.name));
	}

	async function register() {
		const record = await registerDataset(name.trim(), folder.trim());
		if (record) await goto(href(record.name));
	}

	async function remove(project) {
		if (await removeProject(project)) removing = null;
	}
</script>

<div class="sheet">
	<div class="row">
		<h2>Projects</h2>
		<span class="muted small">a dataset, its workflow and its runs</span>
		<span class="grow"></span>
		{#if catalog.datasets.length}
			<button class="primary" onclick={() => (adding = !adding)}>+ New project</button>
		{/if}
	</div>

	{#if adding || (page.ready && !catalog.datasets.length)}
		<section class="card start" data-testid="new-project">
			<h3>{catalog.datasets.length ? 'A new project' : 'Start with a project'}</h3>
			<div class="row">
				<button class="primary" disabled={Boolean(page.working)} onclick={demo}
					>{page.working === 'demo' ? 'Creating…' : 'Create the demo project'}</button
				>
				<span class="muted"
					>Synthetic raw data of a small plate, the example task package and a workflow with four steps.</span
				>
			</div>
			<div class="muted small">Or name a folder: an empty folder, or a dataset of Fractal (OME-Zarr 0.5).</div>
			<div class="row">
				<input placeholder="name" bind:value={name} />
				<input class="grow" placeholder="/absolute/folder" bind:value={folder} />
				<button disabled={!name.trim() || !folder.trim() || Boolean(page.working)} onclick={register}>Create</button>
				{#if catalog.datasets.length}<button class="quiet" onclick={() => (adding = false)}>cancel</button>{/if}
			</div>
		</section>
	{/if}

	{#if catalog.datasets.length}
		<section class="card">
			<table data-testid="projects">
				<thead><tr><th>project</th><th>folder</th><th>last run</th><th></th></tr></thead>
				<tbody>
					{#each catalog.datasets as one (one.name)}
						<tr data-testid="project-row">
							<td><a class="open" href={href(one.name)}>{one.name}</a></td>
							<td class="mono folder">{one.folder}</td>
							<td>
								{#if one.busy}<span class="chip accent">{one.busy}…</span>{/if}
								{#if one.last_run}
									<span class="chip {one.last_run.error ? 'refuse' : tone[one.last_run.state]}" title={one.last_run.error || ''}
										>run {one.last_run.number} · {one.last_run.error ? 'failed' : one.last_run.state}</span
									>
									<span class="muted small">{when(one.last_run.ended || one.last_run.started)}</span>
								{:else if !one.busy}
									<span class="muted small">no run yet</span>
								{/if}
							</td>
							<td class="actions">
								{#if removing === one.name}
									<span class="small">Remove the project? Its folder stays as it is.</span>
									<button class="danger" disabled={Boolean(page.working)} onclick={() => remove(one.name)}>Remove</button>
									<button class="quiet" onclick={() => (removing = null)}>cancel</button>
								{:else}
									<button
										class="quiet danger"
										disabled={Boolean(one.busy)}
										title="Remove the project from the application: its workflow and its runs. The folder of the dataset stays as it is."
										onclick={() => (removing = one.name)}>remove…</button
									>
								{/if}
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</section>
	{:else if !page.ready}
		<div class="muted">Loading…</div>
	{/if}
</div>

<style>
	.start {
		display: flex;
		flex-direction: column;
		gap: 10px;
	}
	.open {
		font-weight: 600;
		text-decoration: none;
	}
	.open:hover {
		text-decoration: underline;
	}
	.folder {
		color: var(--muted);
		overflow-wrap: anywhere;
	}
	.actions {
		text-align: right;
		white-space: nowrap;
	}
</style>
