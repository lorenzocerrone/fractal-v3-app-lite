<script>
	// A folder of the machine where the datasets are, to choose: the user goes down
	// and up through the folders, or writes a path. The runner lists the folders, so
	// the page shows the disk of the runner and not the one of the browser.
	import { folders as readFolders } from '../stores/actions.js';
	import { crumbs } from './project.js';

	// `path`: the folder that the picker shows; the caller reads it. `start`: where
	// it opens, or the home folder of the user.
	let { path = $bindable(null), start = null, found = $bindable(null) } = $props();

	let typed = $state('');
	let hidden = $state(false);
	let error = $state(null);
	let asked = 0;

	// `before`: the text of the input when the user asked. An answer puts its path
	// in the input only when that text is still there: what the user writes while
	// an answer is on its way stays.
	async function go(where, now = hidden, before = typed) {
		const mine = ++asked;
		try {
			const answer = await readFolders(where, now);
			if (mine !== asked) return;
			if (!answer.folder) {
				error = answer.exists ? `${answer.path} is a file, and not a folder` : `no folder ${answer.path}`;
				return;
			}
			error = answer.error ? `the folder cannot be read: ${answer.error}` : null;
			found = answer;
			path = answer.path;
			if (typed === before) typed = answer.path;
		} catch (problem) {
			if (mine === asked) error = problem.message;
		}
	}

	// The picker opens one time, where the caller says. A start that is not there
	// falls back to the home folder, unless the user asked for a folder meanwhile:
	// a list of the folders starts a program at the place, and a user can be faster.
	// The fallback is of the same opening: it keeps the text that the input held then.
	let opened = false;
	$effect(() => {
		if (opened) return;
		opened = true;
		const before = typed;
		go(start).then(() => found || asked !== 1 || go(null, hidden, before));
	});

	function toggleHidden() {
		hidden = !hidden;
		go(path, hidden);
	}
</script>

<div class="picker" data-testid="folder-picker">
	<div class="row">
		<input
			class="grow mono"
			aria-label="the path of the folder"
			placeholder="/absolute/folder"
			bind:value={typed}
			onkeydown={(event) => event.key === 'Enter' && (event.preventDefault(), go(typed.trim()))}
		/>
		<button title="show the folder of this path" disabled={!typed.trim() || typed.trim() === path} onclick={() => go(typed.trim())}
			>go</button
		>
		{#if found}<button class="quiet" title={found.home} onclick={() => go(found.home)}>home</button>{/if}
	</div>
	{#if found}
		<div class="row crumbs">
			{#each crumbs(found.path) as part, index}
				{#if index > 1}<span class="muted">/</span>{/if}
				<button class="quiet crumb" onclick={() => go(part.path)}>{part.name}</button>
			{/each}
		</div>
		<div class="list" role="listbox" aria-label="the folders inside">
			{#if found.parent}
				<button class="entry" onclick={() => go(found.parent)}><span class="icon">↑</span> <span class="muted">the folder above</span></button>
			{/if}
			{#each found.folders as one (one.name)}
				<button class="entry" data-testid="folder-entry" onclick={() => go(`${found.path === '/' ? '' : found.path}/${one.name}`)}>
					<span class="icon">▸</span>
					<span class="name">{one.name}</span>
					{#if one.dataset}<span class="chip ok">dataset</span>{/if}
					{#if one.zarr}<span class="chip">zarr</span>{/if}
				</button>
			{:else}
				<div class="muted small empty">No folder inside.</div>
			{/each}
			{#if found.more}<div class="muted small empty">… and {found.more} more folders: write the path above.</div>{/if}
		</div>
	{/if}
	<div class="row">
		{#if error}<span class="small refuse" data-testid="folder-error">{error}</span>{/if}
		<span class="grow"></span>
		<label class="row small muted"><input type="checkbox" checked={hidden} onchange={toggleHidden} /> hidden folders</label>
	</div>
</div>

<style>
	.picker {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}
	.crumbs {
		gap: 0;
		flex-wrap: wrap;
	}
	.crumb {
		font-family: var(--mono);
		font-size: 12px;
		padding: 0 3px;
	}
	.list {
		border: 1px solid var(--line);
		border-radius: 6px;
		height: 180px;
		overflow: auto;
		background: var(--card);
	}
	.entry {
		display: flex;
		align-items: center;
		gap: 6px;
		width: 100%;
		text-align: left;
		border: none;
		border-radius: 0;
		background: none;
		padding: 3px 8px;
	}
	.entry:hover {
		background: var(--accent-soft);
	}
	.icon {
		color: var(--muted);
		width: 12px;
	}
	.name {
		font-family: var(--mono);
		font-size: 12px;
	}
	.empty {
		padding: 6px 8px;
	}
	.refuse {
		color: var(--refuse);
	}
</style>
