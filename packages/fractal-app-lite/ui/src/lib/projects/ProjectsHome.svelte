<script>
	// The projects: one for each dataset that the application knows, with its
	// workflow and its runs. The page says how big each one is and what its last run
	// did, so a user finds the one to open without opening it.
	import { goto } from '$app/navigation';
	import { api } from '../api.js';
	import { removeProject } from '../stores/actions.js';
	import DemoProjects from './DemoProjects.svelte';
	import { DEMOS, PROJECTS, RUNS, TONE, runStateOf, runStateLabel, busyLabel } from '../words.js';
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
	const shown = $derived(sorted(catalog.datasets, order).filter((one) => matches(one, filter)));

	// The list is as the server has it now: when the page comes here, and when a run
	// or a request of any project starts or ends.
	$effect(() => {
		activity.stamp;
		api.get('/datasets').then((datasets) => (catalog.datasets = datasets), fail);
	});

	async function remove(name) {
		if (await removeProject(name)) removing = null;
	}
</script>

<div class="sheet">
	<div class="row">
		<h2>{PROJECTS.title}</h2>
		<span class="grow"></span>
		{#if catalog.datasets.length > 1}
			<input class="filter" placeholder={PROJECTS.filter} aria-label={PROJECTS.filterLabel} data-testid="project-filter" bind:value={filter} />
			<select bind:value={order} aria-label={PROJECTS.orderLabel}>
				<option value="recent">{PROJECTS.recent}</option>
				<option value="name">{PROJECTS.byTitle}</option>
			</select>
		{/if}
		{#if catalog.datasets.length}
			<button class="primary" onclick={() => (adding = {})}>{PROJECTS.add}</button>
		{/if}
	</div>

	{#if page.ready && !catalog.datasets.length}
		<section class="card start" data-testid="no-projects">
			<h3>{PROJECTS.start}</h3>
			<p class="muted">{PROJECTS.startHelp}</p>
			<h4>{DEMOS.heading}</h4>
			<DemoProjects oncreated={(record) => goto(href(record.name))} />
			<h4>{DEMOS.ownData}</h4>
			<div class="row">
				<button onclick={() => (adding = {})}>{PROJECTS.add}</button>
				<span class="muted">{PROJECTS.ownDataHelp}</span>
			</div>
		</section>
	{:else if !page.ready}
		<div class="muted">{PROJECTS.loading}</div>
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
					{#if one.busy}<span class="chip accent">{busyLabel(one.busy)}</span>{/if}
					{#if one.last_run}
						<a
							class="chip {one.last_run.error ? 'refuse' : TONE[one.last_run.state]}"
							href="{href(one.name)}?run={one.last_run.run}"
							title={one.last_run.error || PROJECTS.openRun}
							data-state={runStateOf(one.last_run)}>{RUNS.run(one.last_run.number)} · {runStateLabel(one.last_run)}</a
						>
						<span class="muted small">{ago(one.last_run.ended || one.last_run.started)}</span>
					{:else if !one.busy}
						<span class="muted small">{RUNS.noRun}</span>
					{/if}
				</div>
				{#if one.project?.description}<div class="description">{one.project.description}</div>{/if}
				<div class="row facts">
					<span>{workflowLine(one.workflow)}</span>
					<span class="muted">·</span>
					<span>{nodeLine(one.nodes)}</span>
					{#if one.nodes?.no_data}<span class="chip temp" title={PROJECTS.noDataTitle}>{PROJECTS.noData(one.nodes.no_data)}</span>{/if}
					{#each missing as lost}
						<a class="chip warn" href={address(lost.package, lost.version)} title={PROJECTS.notRegisteredTitle}
							>{PROJECTS.notRegistered(lost.package, lost.version)}</a
						>
					{/each}
				</div>
				<div class="row foot">
					<span class="mono muted folder" title={PROJECTS.folderTitle}>{one.folder}</span>
					<span class="grow"></span>
					{#if removing === one.name}
						<span class="small">{PROJECTS.removeAsk}</span>
						<button class="danger" disabled={Boolean(page.working)} onclick={() => remove(one.name)}>{PROJECTS.removeIt}</button>
						<button class="quiet" onclick={() => (removing = null)}>{PROJECTS.cancel}</button>
					{:else}
						<button class="quiet" title={PROJECTS.editTitle} onclick={() => (editing = one)}>{PROJECTS.edit}</button>
						<button class="quiet" title={PROJECTS.duplicateTitle} onclick={() => (adding = { copy: one.name })}>{PROJECTS.duplicate}</button>
						<a
							class="quiet"
							href="/api/datasets/{encodeURIComponent(one.name)}/export"
							download
							data-testid="export-project"
							title={PROJECTS.exportTitle}>{PROJECTS.export}</a
						>
						<button
							class="quiet danger"
							disabled={Boolean(one.busy)}
							data-testid="remove-project"
							title={PROJECTS.removeTitle}
							onclick={() => (removing = one.name)}>{PROJECTS.remove}</button
						>
					{/if}
				</div>
			</section>
		{/each}
		{#if catalog.datasets.length && !shown.length}
			<div class="muted">{PROJECTS.noMatch(filter)}</div>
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
	.start p,
	.start h4 {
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
		font-weight: var(--weight-bold);
		font-size: var(--text-lg);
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
