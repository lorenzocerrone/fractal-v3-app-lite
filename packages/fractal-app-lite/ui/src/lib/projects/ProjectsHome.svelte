<script>
	// The projects: one for each dataset that the application knows, with its
	// workflow and its runs. The page says how big each one is and what its last run
	// did, so a user finds the one to open without opening it.
	import { goto } from '$app/navigation';
	import { api } from '../api.js';
	import { createDemo, removeProject } from '../stores/actions.js';
	import { activity } from '../stores/activity.svelte.js';
	import { catalog } from '../stores/catalog.svelte.js';
	import { page, fail } from '../stores/page.svelte.js';
	import EditProject from './EditProject.svelte';
	import NewProject from './NewProject.svelte';
	import { address } from '../tasks/packages.js';
	import { workflowLine, nodeLine, missingPackages, sorted, matches, ago } from './project.js';

	let adding = $state(null); // { copy } while the dialog of a new project is open
	let editing = $state(null); // the record of the project in the dialog
	let removing = $state(null); // the name of the project that the user is about to remove
	let order = $state('recent');
	let filter = $state('');

	const href = (name) => `/projects/${encodeURIComponent(name)}`;
	const tone = { complete: 'ok', incomplete: 'warn', stopped: 'refuse', active: 'accent' };
	const shown = $derived(sorted(catalog.datasets, order).filter((one) => matches(one, filter)));

	// The list is as the server has it now: when the page comes here, and when a run
	// or a request of any project starts or ends.
	$effect(() => {
		activity.stamp;
		api.get('/datasets').then((datasets) => (catalog.datasets = datasets), fail);
	});

	async function demo() {
		const record = await createDemo();
		if (record) await goto(href(record.name));
	}

	async function remove(name) {
		if (await removeProject(name)) removing = null;
	}
</script>

<div class="sheet">
	<div class="row">
		<h2>Projects</h2>
		<span class="muted small">a dataset, its workflow and its runs</span>
		<span class="grow"></span>
		{#if catalog.datasets.length > 1}
			<input class="filter" placeholder="filter" aria-label="filter the projects" bind:value={filter} />
			<select bind:value={order} aria-label="the order of the projects">
				<option value="recent">opened last</option>
				<option value="name">by title</option>
			</select>
		{/if}
		{#if catalog.datasets.length}
			<button class="primary" onclick={() => (adding = {})}>+ New project</button>
		{/if}
	</div>

	{#if page.ready && !catalog.datasets.length}
		<section class="card start" data-testid="no-projects">
			<h3>Start with a project</h3>
			<p class="muted">
				A project is one dataset on the disk, the workflow that makes it, and the runs of that workflow.
			</p>
			<div class="row">
				<button class="primary" disabled={Boolean(page.working)} onclick={demo}
					>{page.working === 'demo' ? 'Creating…' : 'Create the demo project'}</button
				>
				<span class="muted">Synthetic raw data of a small plate, the example task package and a workflow with four steps.</span>
			</div>
			<div class="row">
				<button onclick={() => (adding = {})}>+ New project</button>
				<span class="muted">Your own data: a title, a folder for the dataset, and a workflow.</span>
			</div>
		</section>
	{:else if !page.ready}
		<div class="muted">Loading…</div>
	{/if}

	<div class="list" data-testid="projects">
		{#each shown as one (one.name)}
			{@const title = one.project?.title ?? one.name}
			{@const missing = missingPackages(one.workflow)}
			<section class="card project" data-testid="project-row" data-name={one.name}>
				<div class="row head">
					<a class="open" href={href(one.name)}>{title}</a>
					{#if title !== one.name}<span class="mono muted">{one.name}</span>{/if}
					<span class="grow"></span>
					{#if one.busy}<span class="chip accent">{one.busy}…</span>{/if}
					{#if one.last_run}
						<a class="chip {one.last_run.error ? 'refuse' : tone[one.last_run.state]}" href="{href(one.name)}?run={one.last_run.run}" title={one.last_run.error || 'open the run'}
							>run {one.last_run.number} · {one.last_run.error ? 'failed' : one.last_run.state}</a
						>
						<span class="muted small">{ago(one.last_run.ended || one.last_run.started)}</span>
					{:else if !one.busy}
						<span class="muted small">no run yet</span>
					{/if}
				</div>
				{#if one.project?.description}<div class="description">{one.project.description}</div>{/if}
				<div class="row facts">
					<span>{workflowLine(one.workflow)}</span>
					<span class="muted">·</span>
					<span>{nodeLine(one.nodes)}</span>
					{#if one.nodes?.no_data}<span class="chip temp" title="nodes that a run removed the data of">{one.nodes.no_data} with no data</span>{/if}
					{#each missing as lost}
						<a class="chip warn" href={address(lost.package, lost.version)} title="The workflow names a task package that is not registered"
							>{lost.package} {lost.version} is not registered</a
						>
					{/each}
				</div>
				<div class="row foot">
					<span class="mono muted folder" title="the folder of the dataset">{one.folder}</span>
					<span class="grow"></span>
					{#if removing === one.name}
						<span class="small">Remove the project? Its folder stays as it is.</span>
						<button class="danger" disabled={Boolean(page.working)} onclick={() => remove(one.name)}>Remove</button>
						<button class="quiet" onclick={() => (removing = null)}>cancel</button>
					{:else}
						<button class="quiet" title="the title and the description" onclick={() => (editing = one)}>edit</button>
						<button class="quiet" title="a new project that starts from the workflow of this one" onclick={() => (adding = { copy: one.name })}
							>duplicate</button
						>
						<a class="quiet" href="/api/datasets/{encodeURIComponent(one.name)}/export" download title="the project as a file: its title, its description and its workflow"
							>export</a
						>
						<button
							class="quiet danger"
							disabled={Boolean(one.busy)}
							title="Remove the project from the application: its workflow and its runs. The folder of the dataset stays as it is."
							onclick={() => (removing = one.name)}>remove…</button
						>
					{/if}
				</div>
			</section>
		{/each}
		{#if catalog.datasets.length && !shown.length}
			<div class="muted">No project has “{filter}”.</div>
		{/if}
	</div>
</div>

{#if adding}
	<NewProject copy={adding.copy ?? null} onclose={() => (adding = null)} oncreated={(record) => goto(href(record.name))} />
{/if}
{#if editing}
	<EditProject record={editing} onclose={() => (editing = null)} />
{/if}

<style>
	.filter {
		width: 180px;
	}
	.start {
		display: flex;
		flex-direction: column;
		gap: 10px;
	}
	.start p {
		margin: 0;
	}
	.list {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	.project {
		display: flex;
		flex-direction: column;
		gap: 4px;
	}
	.open {
		font-weight: 600;
		font-size: 14px;
		text-decoration: none;
	}
	.open:hover {
		text-decoration: underline;
	}
	.description {
		color: var(--muted);
		white-space: pre-line;
		max-height: 3.2em;
		overflow: hidden;
	}
	.facts {
		flex-wrap: wrap;
		gap: 6px;
	}
	a.chip {
		text-decoration: none;
	}
	.folder {
		overflow-wrap: anywhere;
	}
	.foot {
		gap: 2px;
	}
	.foot .folder {
		margin-right: 8px;
	}
	a.quiet {
		color: var(--muted);
		text-decoration: none;
		padding: 1px 5px;
		border: 1px solid transparent;
		border-radius: 6px;
	}
	a.quiet:hover {
		color: var(--ink);
		border-color: var(--line);
	}
</style>
