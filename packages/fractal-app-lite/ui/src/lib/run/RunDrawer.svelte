<script>
	// The runs of the project, at the bottom of the workspace. Its bar is always on
	// the page: what the next run does, and the state of the run on the page. Each
	// word of the bar is a tab: the plan of the next run, one run with its jobs, the
	// log of one job, and every run.
	import { untrack } from 'svelte';
	import { layout, set } from '../stores/layout.svelte.js';
	import { history, failure } from '../stores/runs.svelte.js';
	import { selection } from '../stores/selection.svelte.js';
	import { flow } from '../stores/workflow.svelte.js';
	import { planTotals, planLine, onlyScan } from './runButton.js';
	import { TONE } from './words.js';
	import { RUNS, runStateOf, runStateLabel } from '../words.js';
	import PlanTab from './PlanTab.svelte';
	import JobsTab from './JobsTab.svelte';
	import LogTab from './LogTab.svelte';
	import HistoryTab from './HistoryTab.svelte';

	const TABS = ['plan', 'run', 'log', 'history'];
	const tab = $derived(TABS.includes(layout.drawerTab) ? layout.drawerTab : 'plan');
	const on = (name) => layout.drawerOpen && tab === name;

	const check = $derived(flow.preview?.check || []);
	const next = $derived.by(() => {
		if (!flow.preview) return '…';
		if (flow.preview.error) return RUNS.invalid;
		if (onlyScan(check)) return RUNS.scanFirst;
		if (check.length) return RUNS.cannotRun(check.length);
		return planLine(planTotals(flow.preview));
	});
	// What the next run is, for a test (`data-kind`, as the run button): its words are
	// the line above.
	const plan = $derived(
		!flow.preview
			? 'loading'
			: flow.preview.error
				? 'invalid'
				: check.length
					? 'refused'
					: planTotals(flow.preview)?.nothing
						? 'nothing'
						: 'ready'
	);
	const run = $derived(history.run);

	// The selection leads: a job shows its log, and another run shows its jobs. A
	// link from a node, from the projects and from the address does the same.
	let seen = { run: undefined, job: undefined };
	$effect(() => {
		const now = { run: selection.run, job: selection.job };
		untrack(() => {
			if (now.job && now.job !== seen.job) set('drawerTab', 'log');
			else if (now.run !== seen.run && (now.run || seen.job)) set('drawerTab', 'run');
			else if (!now.job && seen.job && tab === 'log') set('drawerTab', 'run');
			seen = now;
		});
	});

	function show(name) {
		set('drawerTab', name);
		set('drawerOpen', true);
	}
</script>

<section class="drawer" data-testid="drawer" data-open={layout.drawerOpen} data-tab={tab}>
	<div class="strip" data-testid="run-status">
		<button
			class="fold"
			data-testid="drawer-toggle"
			aria-expanded={layout.drawerOpen}
			title={layout.drawerOpen ? RUNS.fold : RUNS.show}
			onclick={() => set('drawerOpen', !layout.drawerOpen)}
		>
			<span class="caret">{layout.drawerOpen ? '▾' : '▴'}</span>
			<b>{RUNS.title}</b>
		</button>
		<div class="tabs" role="tablist" aria-label="the runs of the project">
			<button role="tab" class="tab" class:on={on('plan')} aria-selected={on('plan')} data-testid="tab-plan" data-kind={plan} onclick={() => show('plan')}>
				<span>{RUNS.nextRun}</span>
				<span class="next" title={check.join('\n') || null} class:warn={check.length > 0 || Boolean(flow.preview?.error)} class:stale={flow.stale}>{next}</span>
			</button>
			<button role="tab" class="tab" class:on={on('run')} aria-selected={on('run')} data-testid="tab-run" onclick={() => show('run')}>
				{#if run}
					<span>{RUNS.run(run.number)}</span>
					<span class="chip {run.error ? 'refuse' : TONE[run.state]}" title={run.error ? `${failure(run)}: ${run.error}` : ''} data-state={runStateOf(run)}
						>{runStateLabel(run)}</span
					>
				{:else}
					<span class="muted">{RUNS.noRun}</span>
				{/if}
			</button>
			<button role="tab" class="tab" class:on={on('log')} aria-selected={on('log')} data-testid="tab-log" onclick={() => show('log')}
				>{RUNS.log}</button
			>
			<button
				role="tab"
				class="tab"
				class:on={on('history')}
				aria-selected={on('history')}
				data-testid="tab-history"
				onclick={() => show('history')}>{RUNS.history} · {history.runs.length}{history.more ? '+' : ''}</button
			>
		</div>
		<span class="grow"></span>
		{#if layout.drawerOpen}
			<button
				class="quiet"
				title={layout.drawerMax ? RUNS.unfill : RUNS.fill}
				aria-label={layout.drawerMax ? RUNS.unfill : RUNS.fill}
				onclick={() => set('drawerMax', !layout.drawerMax)}>{layout.drawerMax ? '⤓' : '⤒'}</button
			>
		{/if}
	</div>
	{#if layout.drawerOpen}
		<div class="content" role="tabpanel">
			{#if tab === 'plan'}<PlanTab />
			{:else if tab === 'run'}<JobsTab />
			{:else if tab === 'log'}<LogTab />
			{:else}<HistoryTab />{/if}
		</div>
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
		align-items: stretch;
		gap: 4px;
		padding: 0 12px 0 4px;
		height: 34px;
		flex: none;
		background: var(--card);
		border-bottom: 1px solid var(--line);
	}
	.strip > .quiet {
		align-self: center;
	}
	.fold {
		display: flex;
		align-items: center;
		gap: 8px;
		border: none;
		background: none;
		padding: 4px 8px;
	}
	.caret {
		color: var(--muted);
		width: 10px;
	}
	.tabs {
		display: flex;
		min-width: 0;
	}
	.tab {
		display: flex;
		align-items: center;
		gap: 6px;
		min-width: 0;
		border: none;
		border-radius: 0;
		border-bottom: 2px solid transparent;
		background: none;
		padding: 0 10px;
		color: var(--muted);
		white-space: nowrap;
	}
	.tab:hover {
		color: var(--ink);
	}
	.tab.on {
		color: var(--ink);
		border-bottom-color: var(--accent);
		font-weight: var(--weight-bold);
	}
	.next {
		font-weight: var(--weight-normal);
		color: var(--ink);
		max-width: 46vw;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.next.warn {
		color: var(--warn);
	}
	.next.stale {
		opacity: 0.55;
	}
	.content {
		flex: 1;
		min-height: 0;
		overflow: auto;
		padding: 10px 12px 16px;
	}
</style>
