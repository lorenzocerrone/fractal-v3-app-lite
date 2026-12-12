<script>
	// One registered task package: where its tasks run, what uses it, and each task
	// with what it takes, what it creates and its parameters.
	import { goto } from '$app/navigation';
	import { registerPackage, unregisterPackage } from '../stores/packages.svelte.js';
	import { page } from '../stores/page.svelte.js';
	import ParameterForm from '../ParameterForm.svelte';
	import TaskDoc from './TaskDoc.svelte';
	import { address, stateOf, sourceWords, tasksOf, firstLine, resourceWords, removeWords } from './packages.js';
	import { TASKS } from '../words.js';

	// `entry`: the package in the status. `manifest`: its manifest. `open`: the name
	// of the task of the address, or null.
	let { entry, manifest, open = null } = $props();

	let filter = $state('');
	let removing = $state(false);

	const state = $derived(stateOf(entry));
	const all = $derived(tasksOf(manifest));
	const shown = $derived(tasksOf(manifest, filter));
	const reference = $derived({ package: entry.package, version: entry.version });
	const project = (name) => `/projects/${encodeURIComponent(name)}`;
	// A click on the task that is open folds it.
	const toggle = (task) => address(entry.package, entry.version, open === task.name ? null : task.name);

	$effect(() => {
		// Another package: the questions of the last one are gone.
		entry.package;
		entry.version;
		removing = false;
		filter = '';
	});

	async function remove() {
		if (await unregisterPackage(entry, entry.used_by.length > 0)) await goto('/tasks');
		removing = false;
	}

	// The command of the package prints its manifest: the one that starts each task.
	async function readAgain() {
		const found = await registerPackage({ command: entry.commands[0] });
		if (found && found.version !== entry.version) await goto(address(found.package, found.version));
	}
</script>

<section class="card detail" data-testid="package-detail">
	<div class="row">
		<h2>{entry.package}</h2>
		<span class="chip">{entry.version}</span>
		<span class="chip {state.tone}" data-testid="package-state" data-state={entry.environment.state} title={state.title}>{state.text}</span>
		<span class="grow"></span>
		{#if removing}
			<button class="danger" disabled={Boolean(page.working)} onclick={remove}>{TASKS.unregisterIt}</button>
			<button class="quiet" onclick={() => (removing = false)}>{TASKS.cancel}</button>
		{:else}
			{#if entry.commands.length === 1 && entry.environment.state === 'ok'}
				<button
					class="quiet"
					disabled={Boolean(page.working)}
					title={TASKS.readAgainTitle(entry.commands[0])}
					onclick={readAgain}>↻ {TASKS.readAgain}</button
				>
			{/if}
			<button class="quiet danger" data-testid="unregister" title={TASKS.unregisterTitle} onclick={() => (removing = true)}
				>{TASKS.unregister}</button
			>
		{/if}
	</div>
	{#if removing}
		<div class="notice warn" data-testid="unregister-words">
			{#each removeWords(entry) as line}<div>{line}</div>{/each}
		</div>
	{/if}

	{#each entry.problems as problem}
		<div class="notice" data-testid="package-problem">{problem}</div>
	{/each}

	<dl class="facts">
		<dt>{TASKS.environment}</dt>
		<dd>
			<span class="mono" data-testid="package-bin">{entry.environment.bin}</span>
			<div class="muted small">{sourceWords(entry.environment.source)}</div>
		</dd>
		<dt>{TASKS.commands(entry.commands.length)}</dt>
		<dd class="mono">{entry.commands.join(', ') || '—'}</dd>
		<dt>{TASKS.usedBy}</dt>
		<dd data-testid="package-users">
			{#each entry.used_by as user, index}{index ? ', ' : ''}<a href={project(user.dataset)}>{user.title}</a>{:else}<span class="muted"
					>{TASKS.noProject}</span
				>{/each}
		</dd>
	</dl>

	<div class="row tasks-head">
		<h3>{TASKS.tasks(all.length)}</h3>
		<span class="grow"></span>
		{#if all.length > 6}
			<input class="filter" placeholder={TASKS.find} aria-label={TASKS.find} bind:value={filter} />
		{/if}
	</div>
	{#if !manifest}
		<div class="muted">{TASKS.readingManifest}</div>
	{/if}
	{#each shown as { task, scan, key } (key)}
		{@const isOpen = open === task.name}
		<div class="task" data-testid="task-row" data-open={isOpen}>
			<a class="head" href={toggle(task)} data-sveltekit-replacestate data-sveltekit-noscroll aria-expanded={isOpen}>
				<span class="muted caret">{isOpen ? '▾' : '▸'}</span>
				<b class="mono">{task.name}</b>
				{#if scan}<span class="chip offer" data-testid="scan-task" title={TASKS.scanTaskTitle}>{TASKS.scanTask}</span>{/if}
				<span class="chip">OME-Zarr {task.ome_zarr_version}</span>
				{#if !isOpen}<span class="muted small about">{firstLine(task)}</span>{/if}
			</a>
			{#if isOpen}
				<div class="body">
					<TaskDoc {task} {reference} />
					<div class="cap">{TASKS.parameters}</div>
					<ParameterForm schema={task.parameters} values={{}} readonly idPrefix="{key}-" />
					{#if resourceWords(task.resources)}
						<div class="muted small">{TASKS.oneJob} {resourceWords(task.resources)}</div>
					{/if}
					{#if task.other_outputs}
						<div class="muted small">{TASKS.otherOutputs}</div>
					{/if}
				</div>
			{/if}
		</div>
	{/each}
	{#if all.length && !shown.length}
		<div class="muted">{TASKS.noMatch(filter)}</div>
	{/if}
</section>

<style>
	.detail {
		display: flex;
		flex-direction: column;
		gap: 8px;
		min-width: 0;
	}
	.facts {
		display: grid;
		grid-template-columns: max-content 1fr;
		gap: 4px 14px;
		margin: 0;
	}
	dt {
		color: var(--muted);
	}
	dd {
		margin: 0;
		min-width: 0;
		word-break: break-word;
	}
	.tasks-head {
		margin-top: 6px;
	}
	.filter {
		width: 200px;
	}
	.task {
		border-top: 1px solid var(--line);
		padding-top: 6px;
	}
	.head {
		display: flex;
		align-items: center;
		gap: 6px;
		color: inherit;
		text-decoration: none;
		min-width: 0;
	}
	.head:hover b {
		color: var(--accent);
	}
	.caret {
		width: 12px;
		flex: none;
	}
	.about {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		min-width: 0;
	}
	.body {
		display: flex;
		flex-direction: column;
		gap: 8px;
		margin: 6px 0 8px 18px;
	}
</style>
