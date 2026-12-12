<script>
	// The filters of the workflow: named conditions that a `where` names. A filter
	// names no filter. A rename changes each condition that names it.
	import { STEP } from './words.js';
	import Where from './Where.svelte';
	import { fail } from './stores/page.svelte.js';
	import { flow, edited, replace } from './stores/workflow.svelte.js';
	import { uniqueId } from './workflow/newStep.js';
	import { renameFilter, uses } from './workflow/refs.js';

	const names = $derived(Object.keys(flow.draft.filters || {}));
	let refused = $state(null); // { name, uses }

	// The condition of one filter, as the editor of a `where` reads and writes it.
	const holder = (name) => ({
		get where() {
			return flow.draft.filters[name];
		},
		set where(value) {
			flow.draft.filters[name] = value === undefined ? [] : value;
		}
	});

	function add() {
		flow.draft.filters ??= {};
		flow.draft.filters[uniqueId('filter', names)] = { type: 'equals', attribute: 'name', value: '' };
		edited();
	}

	function rename(old, name) {
		try {
			replace(renameFilter($state.snapshot(flow.draft), old, name.trim()).workflow);
		} catch (error) {
			fail(error);
		}
	}

	function remove(name) {
		const found = uses($state.snapshot(flow.draft), 'filter', name);
		if (found.length) {
			refused = { name, uses: found };
			return;
		}
		delete flow.draft.filters[name];
		edited();
	}
</script>

<div class="named" data-testid="filters">
	{#each names as name (name)}
		<div class="one">
			<div class="row">
				<input
					class="mono name"
					aria-label="name of the filter"
					value={name}
					onchange={(event) => rename(name, event.target.value)}
				/>
				<span class="grow"></span>
				<button class="quiet" onclick={() => remove(name)} title={STEP.removeFilter} aria-label={STEP.removeFilter}>×</button>
			</div>
			<Where holder={holder(name)} filters={false} />
		</div>
	{/each}
	{#if refused}
		<div class="notice warn small">
			The filter {refused.name} is named in {refused.uses.length} places: {refused.uses.join('; ')}.
			<button class="quiet" onclick={() => (refused = null)}>×</button>
		</div>
	{/if}
	<button class="quiet small" onclick={add}>+ filter</button>
</div>

<style>
	.named {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	.one {
		display: flex;
		flex-direction: column;
		gap: 4px;
		padding-left: 8px;
		border-left: 3px solid var(--offer);
	}
	.name {
		width: 160px;
	}
</style>
