<script>
	// The workspace of a project, in one page: the outline of the workflow, the
	// editor of one step, the dataset, and the runs in a drawer at the bottom. What
	// the user selects in one pane, the others show. Above the panes: what an agent
	// did in the project, the choice when it wrote while the user was editing, and
	// the offer of a comparison that waits for the person. At the right, the named
	// versions of the workflow, over the dataset when they are open.
	import { tick, untrack } from 'svelte';
	import { afterNavigate, beforeNavigate } from '$app/navigation';
	import { page as route } from '$app/state';
	import { layout, resize, set, view, folded, fold } from '../stores/layout.svelte.js';
	import { fail } from '../stores/page.svelte.js';
	import { history, showRun, noRun } from '../stores/runs.svelte.js';
	import { selection, adopt } from '../stores/selection.svelte.js';
	import { flow, undo, redo } from '../stores/workflow.svelte.js';
	import Handle from '../shell/Handle.svelte';
	import ActivityLine from '../agent/ActivityLine.svelte';
	import Theirs from '../agent/Theirs.svelte';
	import Versions from '../versions/Versions.svelte';
	import CompareOffer from '../versions/CompareOffer.svelte';
	import { versions, openVersions } from '../versions/store.svelte.js';
	import { VERSIONS, RAILS } from '../words.js';
	import DatasetPane from './DatasetPane.svelte';
	import RunDrawer from '../run/RunDrawer.svelte';
	import Outline from './Outline.svelte';
	import EditorPane from './EditorPane.svelte';

	// Back, forward and a link change the address: the selection follows.
	// An address that names a run shows the runs: a link from the projects or from
	// the activity, and a reload. The workspace is on the page after the project is
	// read, so the first address is read here and not in `afterNavigate`.
	if (selection.run) set('drawerOpen', true);
	afterNavigate((navigation) => {
		if (!navigation.to) return;
		adopt(navigation.to.url);
		if (navigation.to.url.searchParams.has('run')) set('drawerOpen', true);
	});

	// While the person has not chosen between the workflow of another and the
	// draft, the draft is in this page only, and the page saves nothing: leaving the
	// project would drop it without a word. So the page stays, and the notice says
	// why. For a reload or a closed window, the browser asks.
	let held = $state(false);
	beforeNavigate((navigation) => {
		if (!flow.theirs) return;
		// The same page of the same project: a change of the selection. Another
		// page of the project, as its viewer, leaves the workspace too.
		const here = navigation.to?.route.id === route.route.id && navigation.to.params?.name === route.params.name;
		if (!navigation.willUnload && here) return;
		navigation.cancel();
		held = true;
	});
	$effect(() => {
		if (!flow.theirs) held = false;
	});

	// The scan or the step in the editor: the one of the selection, or the first step.
	const selected = $derived.by(() => {
		const scans = flow.draft.scans.map((one) => one.id);
		const steps = flow.draft.steps.map((one) => one.id);
		if (selection.step && (steps.includes(selection.step) || scans.includes(selection.step))) return selection.step;
		return steps[0] ?? scans[0] ?? null;
	});

	// The run on the page: the one of the selection, or the run that is active, or
	// the last one.
	const active = $derived(history.runs.find((one) => one.state === 'active'));
	const wanted = $derived(selection.run ?? active?.run ?? history.runs[0]?.run ?? null);
	$effect(() => {
		const id = wanted;
		untrack(() => {
			if (!id) noRun();
			else if (history.run?.run !== id) showRun(id).catch(fail);
		});
	});

	// Undo and redo of the workflow. A text field keeps its own undo.
	function keys(event) {
		if (!(event.metaKey || event.ctrlKey)) return;
		const field = event.target.closest?.('input, textarea, select, dialog, [contenteditable]');
		if (field) return;
		const key = event.key.toLowerCase();
		if (key === 'z' && !event.shiftKey) undo();
		else if ((key === 'z' && event.shiftKey) || key === 'y') redo();
		else return;
		event.preventDefault();
	}

	// The sizes that the user chose, inside what the window has room for.
	let width = $state(0);
	let height = $state(0);
	const CENTRE = 360; // the least width of the editor
	const RAIL = 26; // the width of a folded pane
	const NARROW = 900; // below it, one pane is open beside the editor
	const VERSIONS_WIDTH = 340; // the panel of the versions, over the dataset
	$effect(() => {
		view.narrow = width > 0 && width < NARROW;
	});
	// The rail of the versions takes its width at the right; the open panel is over
	// the dataset, and takes none.
	const room = $derived(width - (versions.open ? 0 : RAIL));
	// The panel closes: the keyboard goes back to the rail that opens it.
	let versionsRail = $state();
	let versionsWereOpen = false;
	$effect(() => {
		const open = versions.open;
		if (versionsWereOpen && !open) tick().then(() => versionsRail?.focus());
		versionsWereOpen = open;
	});
	const noOutline = $derived(folded('outline'));
	const noDataset = $derived(folded('dataset'));
	const outline = $derived(
		noOutline ? RAIL : Math.min(layout.outline, Math.max(180, room - CENTRE - (noDataset ? RAIL : 260)))
	);
	const dataset = $derived(Math.min(layout.dataset, Math.max(260, room - outline - CENTRE)));
	const drawer = $derived(Math.min(layout.drawer, Math.max(120, height - 160)));
	const full = $derived(layout.drawerOpen && layout.drawerMax);
</script>

<svelte:window onkeydown={keys} />

<div class="workspace" bind:clientWidth={width} bind:clientHeight={height} data-testid="workspace">
	<ActivityLine />
	<Theirs {held} />
	<CompareOffer />
	{#if !full}
		<div class="panes">
			{#if noOutline}
				<button class="rail left" title={RAILS.workflowTitle} data-testid="outline-rail" onclick={() => fold('outline', false)}>
					<span>{RAILS.workflow}</span>
				</button>
			{:else}
				<aside class="pane" style:width="{outline}px">
					<Outline {selected} />
				</aside>
				<Handle label="the width of the outline" onmove={(by) => resize('outline', by, 180, room - CENTRE - 260)} />
			{/if}
			<section class="pane centre">
				<EditorPane {selected} />
			</section>
			{#if noDataset}
				<button class="rail" title={RAILS.datasetTitle} data-testid="dataset-rail" onclick={() => fold('dataset', false)}>
					<span>{RAILS.dataset}</span>
				</button>
			{:else}
				<Handle
					label="the width of the dataset pane"
					onmove={(by) => resize('dataset', -by, 260, room - outline - CENTRE)}
				/>
				<aside class="pane" style:width="{dataset}px">
					<DatasetPane {selected} />
				</aside>
			{/if}
			{#if versions.open}
				<div class="over" style:width="{Math.min(VERSIONS_WIDTH, width - CENTRE)}px">
					<Versions />
				</div>
			{:else}
				<button class="rail" title={VERSIONS.railTitle} data-testid="versions-rail" bind:this={versionsRail} onclick={openVersions}>
					<span>{VERSIONS.rail}</span>
				</button>
			{/if}
		</div>
		{#if layout.drawerOpen}
			<Handle
				vertical={false}
				label="the height of the runs"
				onmove={(by) => resize('drawer', -by, 120, height - 160)}
			/>
		{:else}
			<div class="edge"></div>
		{/if}
	{/if}
	<div class="bottom" class:full style:height={layout.drawerOpen && !full ? `${drawer}px` : null}>
		<RunDrawer />
	</div>
</div>

<style>
	.workspace {
		flex: 1;
		min-height: 0;
		display: flex;
		flex-direction: column;
		overflow: hidden;
	}
	.panes {
		position: relative;
		flex: 1;
		min-height: 0;
		display: flex;
	}
	.over {
		position: absolute;
		top: 0;
		right: 0;
		bottom: 0;
		z-index: 5;
		border-left: 1px solid var(--line);
		box-shadow: -6px 0 20px rgb(0 0 0 / 0.08);
	}
	.pane {
		flex: none;
		min-width: 0;
		overflow: auto;
		background: var(--card);
	}
	.pane.centre {
		flex: 1;
		background: var(--page);
	}
	.rail {
		flex: none;
		width: 26px;
		border: none;
		border-left: 1px solid var(--line);
		border-right: none;
		border-radius: 0;
		background: var(--card);
		color: var(--muted);
		padding: 0;
	}
	.rail.left {
		border-left: none;
		border-right: 1px solid var(--line);
	}
	.rail span {
		writing-mode: vertical-rl;
		font-size: 11px;
		text-transform: uppercase;
		letter-spacing: 0.04em;
	}
	.edge {
		flex: none;
		height: 1px;
		background: var(--line);
	}
	.bottom {
		flex: none;
		min-height: 0;
	}
	.bottom.full {
		flex: 1;
	}
</style>
