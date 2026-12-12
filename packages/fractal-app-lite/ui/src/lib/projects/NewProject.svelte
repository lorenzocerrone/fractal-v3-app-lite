<script>
	// A new project: a title, the folder of its dataset, and what its workflow starts
	// from. The server checks the request while the user writes it, and writes nothing
	// before "Create".
	import { createProject, planProject, exportProject } from '../stores/actions.js';
	import { catalog } from '../stores/catalog.svelte.js';
	import { page } from '../stores/page.svelte.js';
	import Dialog from '../shell/Dialog.svelte';
	import FolderPicker from './FolderPicker.svelte';
	import DemoProjects from './DemoProjects.svelte';
	import { DEMOS } from '../words.js';
	import { nameOf, inside, parentOf, planWords, projectOf, sorted } from './project.js';

	// `copy`: the name of a project whose workflow the new one starts from.
	let { onclose, oncreated, copy = null } = $props();

	let demos = $state(false); // the list of the demo projects is open
	let title = $state('');
	let description = $state('');
	let parent = $state(null); // the folder that the picker shows
	let found = $state(null); // what the runner says about it
	let where = $state('inside'); // 'inside': a new folder in it; 'itself': the folder
	let chose = false; // the user chose `where`, and the page no longer does
	let folderName = $state('');
	let named = $state(false); // the user wrote the name of the folder
	// The dialog opens with the project to copy, and the user can choose another.
	// svelte-ignore state_referenced_locally
	let from = $state(copy ? 'copy' : 'empty'); // 'empty', 'file' or 'copy'
	// svelte-ignore state_referenced_locally
	let copyOf = $state(copy ?? '');
	let file = $state(null); // { name, project } of the file that the user chose
	let source = $state(null); // the project file of the copy
	let problem = $state(null); // why the file or the copy cannot be read
	let adopt = $state(false);
	let plan = $state(null);

	const others = $derived(sorted(catalog.datasets, 'name'));
	// The next project goes beside the last one: a user keeps the datasets together.
	const recent = sorted(catalog.datasets)[0];
	const start = recent ? parentOf(recent.folder) : null;

	const name = $derived(named ? folderName.trim() : nameOf(title));
	const folder = $derived(parent ? (where === 'itself' ? parent : name ? inside(parent, name) : null) : null);
	const project = $derived(from === 'file' ? (file?.project ?? null) : from === 'copy' ? source : null);
	const waits = $derived((from === 'file' && !file) || (from === 'copy' && !source));

	// A folder that holds a dataset is a dataset to open, and not a place for a new one.
	$effect(() => {
		if (found && !chose) where = found.dataset ? 'itself' : 'inside';
	});

	// The copy of a project is its file.
	$effect(() => {
		const wanted = from === 'copy' ? copyOf : '';
		source = null;
		if (!wanted) return;
		problem = null;
		exportProject(wanted)
			.then((document) => {
				if (copyOf !== wanted || from !== 'copy') return;
				source = document;
				if (!title.trim()) title = `Copy of ${document.title ?? wanted}`;
			})
			.catch((error) => (problem = error.message));
	});

	async function choose(event) {
		const chosen = event.target.files[0];
		event.target.value = '';
		if (!chosen) return;
		problem = null;
		try {
			const found = projectOf(JSON.parse(await chosen.text()));
			file = { name: chosen.name, project: found };
			from = 'file';
			if (!title.trim() && found.title) title = found.title;
			if (!description.trim() && found.description) description = found.description;
		} catch (error) {
			file = null;
			problem = `${chosen.name}: ${error.message}`;
		}
	}

	// The check of the server, a moment after the last change.
	let asked = 0;
	$effect(() => {
		const body = { title: title.trim(), folder, adopt, ...(project ? { project: $state.snapshot(project) } : {}) };
		const mine = ++asked;
		if (!body.title || !body.folder) {
			plan = null;
			return;
		}
		const timer = setTimeout(async () => {
			const answer = await planProject(body);
			if (mine === asked) plan = answer;
		}, 250);
		return () => clearTimeout(timer);
	});

	const ready = $derived(Boolean(plan) && plan.reasons.length === 0 && !waits && !page.working);

	async function create() {
		const record = await createProject({
			title: title.trim(),
			description: description.trim(),
			folder,
			adopt,
			...(project ? { project: $state.snapshot(project) } : {})
		});
		if (record) oncreated(record);
	}

</script>

<Dialog title="New project" {onclose} width={640} testid="new-project">
	{#if demos}
		<section class="card demo-list">
			<DemoProjects {oncreated} />
		</section>
	{/if}
	<label class="field">
		<span>title</span>
		<!-- svelte-ignore a11y_autofocus -->
		<input class="grow" autofocus placeholder="what the project is, for you" bind:value={title} data-testid="project-title-input" />
	</label>
	<label class="field">
		<span>description</span>
		<input class="grow" placeholder="optional" bind:value={description} />
	</label>

	<div class="cap">the folder of the dataset</div>
	<FolderPicker bind:path={parent} bind:found {start} />
	<div class="choice">
		<label class="row">
			<input type="radio" name="where" value="inside" checked={where === 'inside'} onchange={() => ((where = 'inside'), (chose = true))} />
			a new folder here, with the name
			<input
				class="mono name"
				aria-label="the name of the new folder"
				disabled={where !== 'inside'}
				value={name}
				oninput={(event) => ((folderName = event.target.value), (named = true))}
			/>
		</label>
		<label class="row">
			<input type="radio" name="where" value="itself" checked={where === 'itself'} onchange={() => ((where = 'itself'), (chose = true))} />
			this folder itself
			{#if found?.dataset}<span class="chip ok">it holds a dataset</span>{/if}
		</label>
	</div>

	<div class="cap">the workflow starts from</div>
	<div class="choice">
		<label class="row"><input type="radio" name="from" value="empty" bind:group={from} /> nothing: an empty workflow</label>
		<label class="row">
			<input type="radio" name="from" value="file" bind:group={from} />
			a file: a project or a workflow
			<input type="file" accept="application/json,.json" hidden onchange={choose} data-testid="project-file" />
			<button onclick={(event) => event.currentTarget.previousElementSibling.click()}>choose…</button>
			{#if file}<span class="mono small">{file.name}</span>{/if}
		</label>
		{#if others.length}
			<label class="row">
				<input type="radio" name="from" value="copy" bind:group={from} />
				the workflow of the project
				<select bind:value={copyOf} onchange={() => (from = 'copy')} aria-label="the project to copy">
					<option value="">choose…</option>
					{#each others as one (one.name)}<option value={one.name}>{one.project?.title ?? one.name}</option>{/each}
				</select>
			</label>
		{/if}
		{#if problem}<div class="small refuse">{problem}</div>{/if}
	</div>

	<div class="plan" data-testid="project-plan">
		{#if plan}
			{#each plan.reasons as reason}<div class="notice refuse small">{reason}</div>{/each}
			{#if !plan.reasons.length}
				<div class="small">
					{planWords(plan)}. <span class="muted">The name of the dataset is <span class="mono">{plan.name}</span>.</span>
				</div>
			{/if}
			{#if plan.state === 'content'}
				<label class="row small">
					<input type="checkbox" bind:checked={adopt} />
					The folder holds {plan.entries} {plan.entries === 1 ? 'entry' : 'entries'} and no dataset. Make a dataset there.
				</label>
			{/if}
			{#each plan.warnings || [] as warning}<div class="notice warn small">{warning}</div>{/each}
		{:else}
			<div class="muted small">Give a title and choose a folder.</div>
		{/if}
	</div>

	{#snippet footer()}
		<button aria-expanded={demos} data-testid="show-demos" onclick={() => (demos = !demos)}>{demos ? DEMOS.hide : DEMOS.show}</button>
		<span class="grow"></span>
		<button onclick={onclose}>Cancel</button>
		<button class="primary" disabled={!ready} onclick={create}>{page.working === 'register' ? 'Creating…' : 'Create'}</button>
	{/snippet}
</Dialog>

<style>
	.demo-list {
		margin-bottom: 12px;
	}
	.field {
		display: flex;
		align-items: center;
		gap: 8px;
	}
	.field > span {
		width: 80px;
		color: var(--muted);
		flex: none;
	}
	.field input {
		padding: 4px 8px;
	}
	.choice {
		display: flex;
		flex-direction: column;
		gap: 4px;
	}
	.name {
		width: 220px;
	}
	.plan {
		display: flex;
		flex-direction: column;
		gap: 6px;
		min-height: 22px;
	}
	.refuse {
		color: var(--refuse);
	}
</style>
