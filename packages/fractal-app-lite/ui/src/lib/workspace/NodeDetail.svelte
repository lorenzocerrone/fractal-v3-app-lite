<script>
	// One node of the dataset: its record, where it comes from, and what takes it.
	// Each name of a step, of a run and of a node is a link to it in its pane.
	import { deleteNodes, view } from '../stores/actions.js';
	import { data } from '../stores/data.svelte.js';
	import { set } from '../stores/layout.svelte.js';
	import { page } from '../stores/page.svelte.js';
	import { nodeKey } from '../stores/query.js';
	import { history } from '../stores/runs.svelte.js';
	import { select } from '../stores/selection.svelte.js';
	import { flow } from '../stores/workflow.svelte.js';
	import {
		VIEWABLE,
		WINDOW,
		FEATURES,
		EXPLORER_WINDOW,
		EXPLORER_FEATURES,
		canExplore,
		canView,
		explorerAddress,
		explorerTable,
		inWindow,
		viewTarget,
		viewAddress
	} from '../viewer/window.js';
	import { StateChip } from '../ui/index.js';
	import { NODE_RECORD as WORDS, ACTIONS, RUN_EXTRA } from '../words.js';
	import NodeDot from './NodeDot.svelte';

	// `node`: a node record, or a node that the next run creates (`ghost`).
	// `mark`: what the lens says about it. `has`: whether a key is a node of the tree.
	let { node, mark = null, has = () => false } = $props();

	let cascade = $state(null); // the nodes that a delete removes, before the delete
	let opened = $state(false); // napari opened this node
	let body = $state(null); // the part of the record that scrolls

	const where = (ref) => `${ref.path}${ref.id ? ` · ${ref.id}` : ''}`;
	const inWorkflow = (id) =>
		Boolean(flow.draft?.steps.some((one) => one.id === id) || flow.draft?.scans.some((one) => one.id === id));
	const isScan = $derived(Boolean(node.provenance?.scan) || Boolean(flow.draft?.scans.some((one) => one.id === node.owner)));

	// The run of the node, when the page has it in its list.
	const run = $derived(node.job_mark ? history.runs.find((one) => one.run === node.job_mark.run) : null);

	// The nodes that the job of the node took, as the provenance names them.
	const from = $derived.by(() => {
		const provenance = node.provenance;
		if (!provenance?.primary) return [];
		const found = [{ name: provenance.primary.name, ...provenance.primary }];
		for (const [name, bound] of Object.entries(provenance.secondary || {})) {
			for (const one of Array.isArray(bound) ? bound : bound ? [bound] : []) found.push({ name, ...one });
		}
		return found.filter((one) => one.path != null);
	});

	// The steps that take the node, as the workflow is now.
	const takers = $derived.by(() => {
		const found = [];
		for (const [step, byArgument] of Object.entries(flow.preview?.selected || {})) {
			for (const [argument, refs] of Object.entries(byArgument)) {
				if (refs.some(([path, id]) => path === node.path && (id ?? null) === (node.id ?? null))) {
					found.push({ step, argument });
				}
			}
		}
		return found;
	});

	function showRun() {
		select({ run: run.run, job: node.job_mark.job }, { link: true });
		set('drawerOpen', true);
	}

	async function openViewer() {
		opened = false;
		if (await view(node.path)) opened = true;
	}

	// vizarr, in a small window of its own, which the next node opens in too. A
	// label opens the image that it is of, with the label over it; a table of an
	// image opens the image, with the regions of the table over it.
	const inside = $derived(node.parent ? data.nodes.find((one) => one.path === node.parent.path && !one.id) : null);
	const window_ = $derived(page.name ? viewAddress(page.name, viewTarget(node, inside)) : null);

	const openWindow = (event) => inWindow(window_, WINDOW, FEATURES)(event);

	// The explorer of feature tables: on the tables of this node and of what it holds,
	// or, for a table, on the table itself.
	const table = $derived(explorerTable(node, inside));
	const explorer_ = $derived(
		!page.name ? null : table ? explorerAddress(page.name, table.path, table.table) : explorerAddress(page.name, node.path)
	);
	const openExplorer = (event) => inWindow(explorer_, EXPLORER_WINDOW, EXPLORER_FEATURES)(event);

	async function askDelete() {
		const result = await deleteNodes([{ path: node.path, id: node.id }], true);
		cascade = result?.nodes ?? null;
	}
	// The question of the delete is at the top of the record: in view when it comes.
	$effect(() => {
		if (cascade && body) body.scrollTop = 0;
	});

	async function confirmDelete() {
		await deleteNodes([{ path: node.path, id: node.id }], false);
		cascade = null;
		select({ node: null });
	}

	// What the head offers for this node, and the parts of the record that have a row.
	const explore = $derived(!node.ghost && (canExplore(node) || Boolean(table)) && Boolean(explorer_));
	const viewable = $derived(!node.ghost && canView(node, inside));
	const removable = $derived(!node.ghost && Boolean(node.parent));
	const values = $derived(Object.entries(node.fractal?.values || {}));
	const lineage = $derived(
		Boolean(node.owner || node.job_mark || node.provenance || from.length || takers.length)
	);
	const attributes = $derived(Boolean(values.length || node.value || node.hash));
	// The parameters of the job, one row for each name when they are an object.
	const given = $derived(node.provenance?.parameters);
	const parameters = $derived(
		given && typeof given === 'object' && !Array.isArray(given) ? Object.entries(given) : null
	);
	const plain = (value) => value === null || typeof value !== 'object';
</script>

<section class="detail">
	<header class="head">
		<div class="title">
			<NodeDot type={node.type} hollow={node.state === 'no_data'} dashed={node.ghost} />
			<h3>{node.id ?? node.name}</h3>
			<span class="chip">{node.type}</span>
			{#if node.ghost}<StateChip state="new" title={WORDS.notYetTitle}>{WORDS.notYet}</StateChip>{/if}
			{#if node.state === 'no_data'}<span class="chip temp" title={WORDS.noDataTitle}>{WORDS.noData}</span>{/if}
			<span class="grow"></span>
			<button class="quiet close" title={WORDS.close} aria-label={WORDS.close} onclick={() => select({ node: null })}>×</button>
		</div>
		<div class="path mono">{where(node)}</div>
		{#if explore || viewable || (removable && !cascade)}
			<div class="actions">
				{#if explore}
					<a
						class="button"
						href={explorer_}
						target={EXPLORER_WINDOW}
						data-testid="open-explorer"
						data-table={table?.table ?? null}
						title={table ? WORDS.exploreTableTitle : WORDS.exploreTablesTitle}
						onclick={openExplorer}>{table ? WORDS.exploreTable : WORDS.exploreTables}<span class="out" aria-hidden="true"
							>↗&#xFE0E;</span
						></a
					>
				{/if}
				{#if viewable}
					<div class="open" role="group" aria-label="open in a viewer">
						<span class="muted small">{WORDS.openIn}</span>
						<div class="pair">
							<a
								class="button"
								href={window_}
								target={WINDOW}
								data-testid="open-vizarr"
								aria-label="Open in vizarr"
								title={node.type === 'table'
									? 'the image of the table in a small window of the browser, with the regions of a ROI table over it'
									: 'a viewer in a small window of the browser: one plane, with pan and zoom'}
								onclick={openWindow}>vizarr<span class="out" aria-hidden="true">↗&#xFE0E;</span></a
							>
							{#if VIEWABLE.includes(node.type)}
								<button
									disabled={page.working === 'view'}
									aria-label="Open in napari"
									title="napari, as a program on this machine"
									onclick={openViewer}>napari</button
								>
							{/if}
						</div>
					</div>
				{/if}
				{#if removable && !cascade}
					<button class="quiet remove" disabled={Boolean(page.busy)} onclick={askDelete}>{WORDS.delete}</button>
				{/if}
			</div>
		{/if}
		{#if opened}
			<div class="muted small" data-testid="viewer-opened">napari opens on this machine: it can take a few seconds.</div>
		{/if}
	</header>
	{#if node.ghost || mark || (removable && cascade) || lineage || attributes || node.provenance}
		<div class="body" bind:this={body}>
			{#if removable && cascade}
				<div class="confirm">
					<div>
						The delete removes {cascade.length} nodes: this node, each node inside it, each node that
						a job created from it, and the other nodes of their jobs.
					</div>
					<div class="list mono">
						{#each cascade.slice(0, 12) as ref}<div>{where(ref)}</div>{/each}
						{#if cascade.length > 12}<div>… and {cascade.length - 12} more</div>{/if}
					</div>
					<div class="row">
						<button class="danger solid" disabled={Boolean(page.busy) || Boolean(page.working)} onclick={confirmDelete}
							>Delete {cascade.length} nodes</button
						>
						<button class="quiet" onclick={() => (cascade = null)}>{ACTIONS.cancel}</button>
					</div>
				</div>
			{/if}
			{#if node.ghost}
				<div class="note accent" data-testid="node-coming">
					This node does not exist yet. The next run creates it{node.ready
						? ''
						: ', after the job that its job waits for'}.
				</div>
			{:else if mark}
				<div class="note {mark.tone}" data-testid="node-mark" data-state={mark.state ?? null}>{mark.title}</div>
			{/if}
			{#if lineage}
				<div class="part">
					<h4>{WORDS.lineage}</h4>
					<dl>
						{#if node.owner}
							<dt>{isScan ? WORDS.scan : WORDS.step}</dt>
							<dd>
								{#if inWorkflow(node.owner)}
									<button class="link" data-testid="node-step" onclick={() => select({ step: node.owner }, { link: true })}
										>{node.owner}</button
									>
								{:else}
									{node.owner}
								{/if}
								{#if node.output}<span class="muted"> · output {node.output}</span>{/if}
							</dd>
						{/if}
						{#if node.job_mark}
							<dt>{isScan ? WORDS.probe : WORDS.run}</dt>
							<dd>
								{#if run}
									<button class="link" data-testid="node-run" title={RUN_EXTRA.nodeRunTitle} onclick={showRun}
										>{RUN_EXTRA.nodeRun(run.number)}</button
									>
								{:else if isScan}
									<span class="mono" title="probe {node.job_mark.run}">{node.job_mark.run.slice(0, 8)}…</span>
								{:else}
									<span class="mono" title="run {node.job_mark.run}, job {node.job_mark.job}"
										>{node.job_mark.run.slice(0, 8)}…</span
									>
								{/if}
							</dd>
						{/if}
						{#if node.provenance}
							<dt>{WORDS.task}</dt>
							<dd>{node.provenance.task.package} · {node.provenance.task.name} {node.provenance.task.version}</dd>
						{/if}
						{#if from.length}
							<dt>{WORDS.madeFrom}</dt>
							<dd class="links" data-testid="node-from">
								{#each from.slice(0, 8) as one}
									<div>
										<span class="muted">{one.name}</span>
										{#if has(nodeKey(one))}
											<button class="link mono" onclick={() => select({ node: nodeKey(one) }, { link: true })}
												>{where(one)}</button
											>
										{:else}
											<span class="mono">{where(one)}</span>
										{/if}
									</div>
								{/each}
								{#if from.length > 8}<div class="muted">… and {from.length - 8} more</div>{/if}
							</dd>
						{/if}
						{#if takers.length}
							<dt>{WORDS.takenBy}</dt>
							<dd class="links" data-testid="node-takers">
								{#each takers as one}
									<div>
										<button class="link" onclick={() => select({ step: one.step }, { link: true })}>{one.step}</button>
										<span class="muted">as {one.argument}</span>
									</div>
								{/each}
							</dd>
						{/if}
					</dl>
				</div>
			{/if}
			{#if attributes}
				<div class="part">
					<h4>{WORDS.attributes}</h4>
					<dl>
						{#each values as [name, value]}
							<dt>{name}</dt>
							<dd class="mono">{JSON.stringify(value)}</dd>
						{/each}
						{#if node.value}
							<dt>{WORDS.value}</dt>
							<dd><pre>{JSON.stringify(node.value, null, 1)}</pre></dd>
						{/if}
						{#if node.hash}
							<dt>{WORDS.hash}</dt>
							<dd class="mono" title={node.hash}>{node.hash.slice(0, 16)}…</dd>
						{/if}
					</dl>
				</div>
			{/if}
			{#if node.provenance}
				<div class="part">
					<h4>{WORDS.parameters}</h4>
					{#if parameters?.length}
						<dl>
							{#each parameters as [name, value]}
								<dt>{name}</dt>
								<dd>
									{#if plain(value)}
										<span class="mono">{JSON.stringify(value)}</span>
									{:else}
										<pre>{JSON.stringify(value, null, 1)}</pre>
									{/if}
								</dd>
							{/each}
						</dl>
					{:else}
						<pre>{JSON.stringify(given, null, 1)}</pre>
					{/if}
				</div>
			{/if}
		</div>
	{/if}
</section>

<style>
	/* The head stays in place: the name of the node and what the user can do with it.
	   The facts of the record scroll below it. */
	.detail {
		flex: 0 1 auto;
		min-height: 0;
		display: flex;
		flex-direction: column;
	}
	.head {
		flex: none;
		display: flex;
		flex-direction: column;
		gap: 6px;
		padding: 10px 12px;
	}
	.title {
		display: flex;
		align-items: center;
		gap: 6px;
		min-width: 0;
	}
	h3 {
		font-family: var(--mono);
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.title .chip {
		flex: none;
	}
	.close {
		flex: none;
		margin: -2px -5px -2px 0;
		font-size: 15px;
		line-height: 1.2;
	}
	.path {
		margin-top: -4px;
		color: var(--muted);
		overflow-wrap: anywhere;
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px 8px;
		margin-top: 2px;
		font-size: 12px;
	}
	.actions button,
	.actions a {
		padding: 2px 8px;
	}
	.open {
		display: flex;
		align-items: center;
		gap: 6px;
	}
	/* The viewers, as one control of two parts. */
	.pair {
		display: flex;
	}
	.pair > * {
		border-radius: 0;
	}
	.pair > * + * {
		margin-left: -1px;
	}
	.pair > :first-child {
		border-top-left-radius: 6px;
		border-bottom-left-radius: 6px;
	}
	.pair > :last-child {
		border-top-right-radius: 6px;
		border-bottom-right-radius: 6px;
	}
	/* The border and the ring of one part are whole, over the part beside it. */
	.pair > :hover,
	.pair > :focus-visible {
		position: relative;
		z-index: 1;
	}
	/* A link that opens a window of the browser. */
	.out {
		margin-left: 4px;
		color: var(--muted);
		font-size: 11px;
	}
	/* Its words end where the cross of the head ends. */
	.actions .remove {
		margin: 0 -6px 0 auto;
		padding: 2px 6px;
		color: var(--refuse);
	}
	.remove:hover:not(:disabled) {
		color: var(--refuse);
		border-color: var(--refuse);
		background: var(--refuse-soft);
	}
	.body {
		flex: 0 1 auto;
		min-height: 48px;
		overflow: auto;
		display: flex;
		flex-direction: column;
		gap: 10px;
		padding: 10px 12px 12px;
		border-top: 1px solid var(--line);
	}
	.body > * {
		flex: none;
	}
	.note {
		border-left: 3px solid var(--line);
		border-radius: 0 6px 6px 0;
		background: var(--page);
		padding: 5px 10px;
		font-size: 12px;
	}
	.note.accent {
		border-color: var(--accent);
		background: var(--accent-soft);
	}
	.note.ok {
		border-color: var(--ok);
		background: var(--ok-soft);
	}
	.note.warn {
		border-color: var(--warn);
		background: var(--warn-soft);
	}
	.note.refuse {
		border-color: var(--refuse);
		background: var(--refuse-soft);
	}
	.note.temp {
		border-color: var(--temp);
	}
	.confirm {
		display: flex;
		flex-direction: column;
		gap: 8px;
		border-radius: 8px;
		background: var(--refuse-soft);
		color: var(--refuse);
		padding: 8px 10px;
		font-size: 12px;
	}
	/* The list scrolls by itself: a long one does not push the buttons away. */
	.list {
		max-height: 112px;
		overflow: auto;
		border-radius: 5px;
		background: var(--card);
		color: var(--ink);
		padding: 4px 8px;
		overflow-wrap: anywhere;
	}
	.solid {
		background: var(--refuse);
		border-color: var(--refuse);
		color: #fff;
	}
	.solid:hover:not(:disabled) {
		border-color: var(--refuse);
		filter: brightness(0.92);
	}
	.part {
		display: flex;
		flex-direction: column;
		gap: 5px;
	}
	h4 {
		margin: 0;
		font-size: var(--text-sm);
		font-weight: var(--weight-bold);
		color: var(--ink-2);
	}
	.part + .part {
		border-top: 1px solid var(--line);
		padding-top: 9px;
	}
	/* The values of the parts start on one line. A long name of an attribute or of a
	   parameter, which is of the data, takes the room that it needs. */
	dl {
		display: grid;
		grid-template-columns: fit-content(45%) minmax(0, 1fr);
		align-items: baseline;
		gap: 3px 10px;
		margin: 0;
	}
	dt {
		min-width: 68px;
		color: var(--muted);
		font-size: 12px;
		overflow-wrap: anywhere;
	}
	dd {
		margin: 0;
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.links {
		display: flex;
		flex-direction: column;
		gap: 1px;
	}
	.link {
		border: none;
		border-radius: 0;
		background: none;
		padding: 0;
		color: var(--accent);
		text-align: left;
		cursor: pointer;
	}
	.link:hover {
		text-decoration: underline;
	}
</style>
