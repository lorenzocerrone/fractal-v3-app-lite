<script>
	// The runs of the project, at the bottom of the workspace. Folded, it is one line:
	// what the next run does, and the state of the last run. Open, it holds the plan
	// of the next run, the runs, and the record of one run with its jobs and its log.
	import { layout, set } from '../stores/layout.svelte.js';
	import { history, failure } from '../stores/runs.svelte.js';
	import { flow } from '../stores/workflow.svelte.js';
	import { planTotals, planLine } from './runButton.js';
	import Runs from '../Runs.svelte';

	const check = $derived(flow.preview?.check || []);
	const next = $derived.by(() => {
		if (!flow.preview) return '…';
		if (flow.preview.error) return 'the workflow is not valid';
		if (check.length) return `a run request is refused: ${check.length === 1 ? check[0] : `${check.length} reasons`}`;
		return planLine(planTotals(flow.preview));
	});
	const active = $derived(history.runs.find((one) => one.state === 'active'));
	const last = $derived(active ?? history.runs[0]);
	const tone = { complete: 'ok', incomplete: 'warn', stopped: 'refuse', active: 'accent' };
</script>

<section class="drawer" data-testid="drawer" data-open={layout.drawerOpen}>
	<div class="strip" data-testid="run-status">
		<button
			class="fold"
			data-testid="drawer-toggle"
			aria-expanded={layout.drawerOpen}
			title={layout.drawerOpen ? 'fold the runs' : 'show the plan of the next run, the runs and their jobs'}
			onclick={() => set('drawerOpen', !layout.drawerOpen)}
		>
			<span class="caret">{layout.drawerOpen ? '▾' : '▴'}</span>
			<b>Runs</b>
			<span class="muted">next</span>
			<span class="next" class:warn={check.length > 0 || Boolean(flow.preview?.error)}>{next}</span>
		</button>
		<span class="grow"></span>
		{#if last}
			<span class="chip {last.error ? 'refuse' : tone[last.state]}" title={last.error || ''}
				>run {last.number} · {last.error ? failure(last).toLowerCase() : last.state}</span
			>
		{:else}
			<span class="muted small">no run yet</span>
		{/if}
		{#if layout.drawerOpen}
			<button
				class="quiet"
				title={layout.drawerMax ? 'show the workflow and the dataset again' : 'fill the page'}
				onclick={() => set('drawerMax', !layout.drawerMax)}>{layout.drawerMax ? '⤓' : '⤒'}</button
			>
		{/if}
	</div>
	{#if layout.drawerOpen}
		<div class="content"><Runs /></div>
	{/if}
</section>

<style>
	.drawer {
		display: flex;
		flex-direction: column;
		height: 100%;
		min-height: 0;
		background: var(--page);
	}
	.strip {
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 0 12px 0 4px;
		height: 34px;
		flex: none;
		background: var(--card);
		border-bottom: 1px solid var(--line);
	}
	.fold {
		display: flex;
		align-items: center;
		gap: 8px;
		border: none;
		background: none;
		min-width: 0;
		padding: 4px 8px;
	}
	.caret {
		color: var(--muted);
		width: 10px;
	}
	.next {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.next.warn {
		color: var(--warn);
	}
	.content {
		flex: 1;
		min-height: 0;
		overflow: auto;
		padding: 10px 12px 16px;
	}
</style>
