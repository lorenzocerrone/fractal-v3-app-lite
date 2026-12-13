<script module>
	// Whether the view is built: the centre shows it for `show=history`
	// (`centre/views.js`).
	export const filled = true;
</script>

<script>
	// The history in the centre (boards O and T7): the runs and the saved versions of
	// the workflow as one list, the probes of the scans (`HistoryTab`), and the
	// comparisons of results (`Comparisons`), beside the scans when the centre is wide
	// enough. The head says how many of each, keeps the workflow of now under a name
	// ("Save version…"), and goes to the workflow. The status line opens it.
	import { tick, untrack } from 'svelte';
	import Comparisons from '../compare/Comparisons.svelte';
	import HistoryTab from '../run/HistoryTab.svelte';
	import { history } from '../stores/runs.svelte.js';
	import { select } from '../stores/selection.svelte.js';
	import { flow } from '../stores/workflow.svelte.js';
	import { versions, followVersions, saveVersion } from '../versions/store.svelte.js';
	import { isSaved } from '../versions/versions.js';
	import { HISTORY, RUNS, VERSIONS } from '../words.js';

	// The list of the versions, while the view is on the page.
	$effect(() => untrack(followVersions));

	// The runs of the project: the number of the newest is their count, older pages too.
	const runs = $derived(history.runs[0]?.number ?? 0);
	const saved = $derived((versions.list || []).filter(isSaved).length);

	let naming = $state(false);
	let name = $state('');
	let field = $state();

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
		if (event.key !== 'Escape') return;
		event.stopPropagation();
		naming = false;
	}
</script>

<div class="view" data-testid="history-view">
	<div class="head">
		<h2 class="text-title-xl">{RUNS.history}</h2>
		<span class="muted" data-testid="history-counts" data-runs={runs} data-versions={saved}
			>{HISTORY.runs(runs)} · {HISTORY.versions(saved)}</span
		>
		<span class="grow"></span>
		<button data-testid="save-version" title={VERSIONS.saveTitle} disabled={naming || !flow.draft} onclick={startNaming}
			>{VERSIONS.save}</button
		>
		<button title={HISTORY.workflowTitle} data-testid="history-workflow" onclick={() => select({ show: 'workflow' }, { link: true })}
			>{HISTORY.workflow}</button
		>
	</div>
	{#if naming}
		<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
		<form class="name" data-testid="version-form" onsubmit={save} onkeydown={keys}>
			<label class="row grow">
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
			<button type="button" class="quiet" onclick={() => (naming = false)}>{VERSIONS.cancel}</button>
			<button type="submit" class="primary" disabled={!name.trim() || versions.saving} data-testid="version-save"
				>{VERSIONS.saveIt}</button
			>
		</form>
	{/if}
	<div class="tables">
		<HistoryTab />
		<Comparisons />
	</div>
</div>

<style>
	.view {
		display: flex;
		flex-direction: column;
		gap: 14px;
		min-width: 0;
	}
	.head {
		display: flex;
		align-items: baseline;
		gap: 12px;
	}
	.head h2 {
		font-weight: var(--weight-title);
		letter-spacing: -0.02em;
	}
	.head button {
		align-self: center;
	}
	/* The grid of the tables of `HistoryTab` takes the comparisons as its third box:
	   the list over the whole width, and under it the scans and the comparisons. */
	.tables {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(100%, 520px), 1fr));
		gap: 14px;
		align-items: start;
	}
	.tables > :global(.history) {
		display: contents;
	}
	.name {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 8px 12px;
		border: 1px solid var(--line);
		border-radius: var(--radius);
		background: var(--card);
	}
	.name label {
		flex-wrap: nowrap;
		gap: 8px;
	}
</style>
