<script>
	// The named versions of the workflow, the newest first: the ones that a person
	// or an agent saved, and the copy of each run. Each says who made it, and what
	// changed since it against the workflow of now; "Restore" brings it back as one
	// change that undo takes back. "Save version…" keeps the workflow of now.
	import { onMount, tick } from 'svelte';
	import { flow } from '../stores/workflow.svelte.js';
	import { VERSIONS } from '../words.js';
	import { versions, closeVersions, saveVersion, restoreVersion } from './store.svelte.js';
	import { authorMark, sinceWords, when } from './versions.js';

	let naming = $state(false);
	let name = $state('');
	let field = $state();
	let shown = $state({}); // the versions whose changes are unfolded, by id
	let panel = $state();

	// The button that opened the panel leaves the page: the keyboard goes to the
	// panel, so that Escape closes it.
	onMount(() => panel?.focus());

	const now = $derived(flow.draft ? $state.snapshot(flow.draft) : null);
	// What changed since each version whose workflow the page read: null while it reads.
	const since = $derived(
		Object.fromEntries(
			(versions.list || []).map((one) => {
				const workflow = versions.workflows[one.id];
				return [one.id, workflow && now ? sinceWords(workflow, now) : null];
			})
		)
	);

	async function startNaming() {
		naming = true;
		name = '';
		await tick();
		field?.focus();
	}

	async function save(event) {
		event.preventDefault();
		const text = name.trim();
		if (!text || versions.saving) return;
		if (await saveVersion(text)) naming = false;
	}

	function keys(event) {
		if (event.key === 'Escape') {
			event.stopPropagation();
			if (naming) naming = false;
			else closeVersions();
		}
	}
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<aside class="versions" data-testid="versions" aria-label={VERSIONS.title} tabindex="-1" bind:this={panel} onkeydown={keys}>
	<div class="head row">
		<h3>{VERSIONS.title}</h3>
		<span class="grow"></span>
		<button data-testid="save-version" title={VERSIONS.saveTitle} disabled={naming || !flow.draft} onclick={startNaming}
			>{VERSIONS.save}</button
		>
		<button class="quiet" aria-label={VERSIONS.close} title={VERSIONS.close} data-testid="versions-close" onclick={closeVersions}
			>×</button
		>
	</div>
	{#if naming}
		<form class="name" data-testid="version-form" onsubmit={save}>
			<label class="row">
				<span class="muted small">{VERSIONS.name}</span>
				<input
					class="grow"
					bind:this={field}
					bind:value={name}
					placeholder={VERSIONS.namePlaceholder}
					maxlength="200"
					data-testid="version-name"
				/>
			</label>
			<div class="row end">
				<button type="button" class="quiet" onclick={() => (naming = false)}>{VERSIONS.cancel}</button>
				<button type="submit" class="primary" disabled={!name.trim() || versions.saving} data-testid="version-save"
					>{VERSIONS.saveIt}</button
				>
			</div>
		</form>
	{/if}
	<div class="list">
		{#if versions.list === null}
			<p class="muted small">{VERSIONS.reading}</p>
		{:else if versions.list.length === 0}
			<p class="muted small" data-testid="versions-empty">{VERSIONS.empty}</p>
		{:else}
			<ol>
				{#each versions.list as one (one.id)}
					{@const mark = authorMark(one.author)}
					{@const changes = since[one.id]}
					<li data-testid="version" data-id={one.id} data-kind={mark.kind} data-same={changes ? changes.length === 0 : null}>
						<div class="row top">
							<span class="chip {mark.kind === 'agent' ? 'accent' : ''}" title={mark.title} data-testid="version-mark"
								>{mark.label}</span
							>
							<b class="grow title" title={one.name}>{one.name}</b>
							<span class="muted small">{when(one.time)}</span>
						</div>
						<div class="row bottom">
							{#if changes === null}
								<span class="muted small">{VERSIONS.reading}</span>
							{:else if changes.length === 0}
								<span class="chip ok" data-testid="version-same">{VERSIONS.same}</span>
							{:else}
								<button
									class="chip warn pick"
									aria-expanded={!!shown[one.id]}
									data-testid="version-changes"
									data-count={changes.length}
									onclick={() => (shown = { ...shown, [one.id]: !shown[one.id] })}
									>{shown[one.id] ? '▾' : '▸'} {VERSIONS.changes(changes.length)}</button
								>
							{/if}
							<span class="grow"></span>
							{#if changes?.length}
								<button
									class="small"
									data-testid="version-restore"
									disabled={!!flow.theirs}
									title={flow.theirs ? VERSIONS.restoreHeld : VERSIONS.restoreTitle}
									onclick={() => restoreVersion(one.id)}>{VERSIONS.restore}</button
								>
							{/if}
						</div>
						{#if changes?.length && shown[one.id]}
							<div class="since small" data-testid="version-since">
								<span class="muted">{VERSIONS.since}</span>
								<ul>
									{#each changes as phrase}<li>{phrase}</li>{/each}
								</ul>
							</div>
						{/if}
					</li>
				{/each}
			</ol>
		{/if}
	</div>
</aside>

<style>
	.versions {
		display: flex;
		flex-direction: column;
		min-height: 0;
		height: 100%;
		background: var(--card);
	}
	.versions:focus {
		outline: none;
	}
	.head {
		flex: none;
		gap: 6px;
		padding: 8px 12px;
		border-bottom: 1px solid var(--line);
	}
	h3 {
		margin: 0;
		font-size: var(--text-lg);
		font-weight: var(--weight-bold);
		color: var(--ink);
	}
	.name {
		flex: none;
		display: flex;
		flex-direction: column;
		gap: 6px;
		padding: 8px 12px;
		border-bottom: 1px solid var(--line);
		background: var(--page);
	}
	.name label {
		gap: 8px;
		flex-wrap: nowrap;
	}
	.end {
		justify-content: flex-end;
		gap: 6px;
	}
	.list {
		flex: 1;
		min-height: 0;
		overflow: auto;
	}
	.list > p {
		margin: 12px;
	}
	ol {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	ol > li {
		display: flex;
		flex-direction: column;
		gap: 4px;
		padding: 8px 12px;
		border-bottom: 1px solid var(--line);
	}
	.top,
	.bottom {
		gap: 6px;
		flex-wrap: nowrap;
	}
	.title {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-weight: var(--weight-medium);
	}
	.pick {
		cursor: pointer;
	}
	.since {
		color: var(--ink-2);
	}
	.since ul {
		margin: 2px 0 0;
		padding-left: 18px;
	}
</style>
