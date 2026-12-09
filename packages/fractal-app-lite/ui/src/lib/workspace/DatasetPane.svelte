<script>
	// The dataset of the project: its nodes as a tree, a lens that marks the nodes of
	// one question, and the record of one node. The tree holds each node that exists
	// and, with a lens, the nodes that the next run creates. A filled dot is a node
	// with its data, a hollow dot a node whose data a clear removed, a dashed dot a
	// node that does not exist yet.
	import { untrack } from 'svelte';
	import { sync } from '../stores/actions.js';
	import { data } from '../stores/data.svelte.js';
	import { fold, layout, set } from '../stores/layout.svelte.js';
	import { lens } from '../stores/lens.svelte.js';
	import { page } from '../stores/page.svelte.js';
	import { nodeKey } from '../stores/query.js';
	import { history } from '../stores/runs.svelte.js';
	import { selection, select } from '../stores/selection.svelte.js';
	import { flow } from '../stores/workflow.svelte.js';
	import { lensOf, ghostOf } from './lens.js';
	import { treeOf, rowsOf, above, windowOf } from './rows.js';
	import Handle from '../shell/Handle.svelte';
	import NodeDetail from './NodeDetail.svelte';

	let { selected = null } = $props(); // the step or the scan in the editor

	const ROW = 22; // the height of a row in pixels, as in the style below
	const chosen = $derived(selection.node); // the key of the node in the detail
	let collapsed = $state(new Set());
	let synced = $state(null);
	let box = $state(null); // the element that scrolls the tree
	let top = $state(0);
	let height = $state(0);
	let whole = $state(0); // the height of the pane
	let side = $state(0); // the height of the record of the node

	// The record of a node is as high as what it holds, up to half of the pane. A
	// drag of the line above it gives it a height: the view of an image needs room.
	function sizeDetail(by) {
		const most = Math.max(120, whole - 170);
		set('detail', Math.min(Math.max((layout.detail ?? side) - by, 120), most));
	}

	const isScan = $derived(Boolean(flow.draft?.scans.some((one) => one.id === selected)));
	const names = $derived(Object.keys(flow.preview?.selected?.[selected] || {}));
	const argument = $derived(names.includes(lens.argument) ? lens.argument : null);
	const only = $derived(lens.only && lens.kind !== 'all');
	const found = $derived(
		lensOf(
			{ kind: lens.kind, argument },
			{ answer: flow.preview, nodes: data.nodes, step: selected, scan: isScan, run: history.run }
		)
	);
	const tree = $derived(treeOf(data.nodes, found.ghosts));
	const rows = $derived(rowsOf(tree, { collapsed, marks: found.marks, only }));
	// A long tree draws the rows of its window only.
	const shown = $derived(windowOf(rows.length, { top, height, row: ROW }));

	// The node of the detail: a node of the tree, or a node that the next run creates
	// and that the lens does not show.
	const node = $derived.by(() => {
		if (!chosen) return null;
		const there = tree.byKey.get(chosen);
		if (there) return there;
		const coming = (flow.preview?.new || []).find((one) => nodeKey(one) === chosen);
		return coming ? ghostOf(coming) : null;
	});

	const kinds = $derived.by(() => {
		const count = {};
		for (const one of data.nodes) count[one.type] = (count[one.type] || 0) + 1;
		return Object.entries(count);
	});

	const options = $derived([
		['next', 'what the next run changes'],
		['in', selected ? `the inputs of ${selected}` : 'the inputs of the step'],
		['out', selected ? `the outputs of ${selected}` : 'the outputs of the step'],
		['run', history.run ? `the nodes of run ${history.run.number}` : 'the nodes of the run'],
		['all', 'no mark']
	]);

	// A large dataset opens with its wells closed, one time.
	let closedOnce = false;
	$effect(() => {
		if (closedOnce || data.nodes.length <= 250) return;
		closedOnce = true;
		collapsed = new Set(data.nodes.filter((one) => one.type === 'well').map(nodeKey));
	});

	// The node of the selection is in view: the nodes above it open, and the tree
	// scrolls to it, when the selection changes or when its node arrives. The row
	// then stays in view while the tree changes around it: the nodes of the next run
	// arrive after the nodes that exist, and a run creates nodes. When the user
	// scrolls, or opens or closes a node, the tree is theirs: `held` is null, and
	// nothing scrolls until the next selection.
	const known = $derived(Boolean(chosen) && tree.byKey.has(chosen));
	let held = $state(null); // the key of the row that the tree keeps in view
	$effect(() => {
		const key = chosen;
		const there = known;
		untrack(() => {
			if (!key || !there) {
				held = null;
				return;
			}
			const closed = above(tree, key).filter((one) => collapsed.has(one));
			if (closed.length) collapsed = new Set([...collapsed].filter((one) => !closed.includes(one)));
			held = key;
		});
	});
	// After the page drew the rows: the least scroll that shows the row.
	$effect(() => {
		const key = held;
		const at = key ? rows.findIndex((row) => row.key === key) : -1;
		const room = height;
		if (at < 0 || !box || !room) return;
		const y = at * ROW;
		if (y < box.scrollTop) box.scrollTop = y;
		else if (y + ROW > box.scrollTop + room) box.scrollTop = y + ROW - room;
	});
	const free = () => (held = null);

	function toggle(key) {
		const next = new Set(collapsed);
		if (next.has(key)) next.delete(key);
		else next.add(key);
		collapsed = next;
	}

	// The arrow keys move in the tree, as in a file browser.
	function keys(event) {
		if (event.target !== box) return;
		const at = rows.findIndex((row) => row.key === chosen);
		const row = rows[at];
		const go = (index) => rows[index] && select({ node: rows[index].key });
		if (event.key === 'ArrowDown') go(at + 1);
		else if (event.key === 'ArrowUp') go(Math.max(at - 1, 0));
		else if (event.key === 'Home') go(0);
		else if (event.key === 'End') go(rows.length - 1);
		else if (event.key === 'ArrowRight' && row) {
			if (row.closed) toggle(row.key);
			else if (row.below) go(at + 1);
		} else if (event.key === 'ArrowLeft' && row) {
			if (row.below && !row.closed && !only) toggle(row.key);
			else if (row.node.parent) select({ node: nodeKey(row.node.parent) });
		} else if (event.key === 'Escape' && chosen) select({ node: null });
		else return free(); // a key that scrolls, for example
		event.preventDefault();
	}
</script>

<div class="layout" data-testid="dataset" bind:clientHeight={whole}>
	<section class="top-part">
		<div class="row top">
			<span class="cap">dataset</span>
			<span class="muted small">{data.nodes.length} nodes</span>
			<span class="grow"></span>
			<button
				disabled={Boolean(page.busy) || Boolean(page.working)}
				title="Read the dataset on disk again: the disk is authoritative"
				onclick={async () => (synced = await sync())}>{page.working === 'sync' ? 'Syncing…' : 'Sync'}</button
			>
			<button class="quiet" title="fold the dataset pane" onclick={() => fold('dataset', true)}>⟩</button>
		</div>
		<div class="kinds muted small">
			{#each kinds as [type, count]}<span>{count} {type}</span>{/each}
		</div>
		<div class="row lens">
			<label class="row small"
				><span class="muted">show</span>
				<select
					data-testid="lens"
					value={lens.kind}
					onchange={(event) => {
						lens.kind = event.target.value;
						lens.argument = null;
					}}
				>
					{#each options as [kind, words]}<option value={kind}>{words}</option>{/each}
				</select></label
			>
			{#if lens.kind === 'in' && names.length > 1}
				<select
					class="small"
					aria-label="the node argument"
					data-testid="lens-argument"
					value={argument ?? ''}
					onchange={(event) => (lens.argument = event.target.value || null)}
				>
					<option value="">each argument</option>
					{#each names as name}<option>{name}</option>{/each}
				</select>
			{/if}
			{#if lens.kind !== 'all'}
				<label class="row small" title="The tree holds the marked nodes and the nodes above them"
					><input type="checkbox" bind:checked={lens.only} data-testid="lens-only" />only these</label
				>
			{/if}
		</div>
		{#if found.words}
			<div class="small words" class:stale={flow.stale} data-testid="lens-words">{found.words}</div>
		{/if}
		{#each found.notes as note}
			<div class="small muted">{note}</div>
		{/each}
		{#if synced}
			<div class="notice {synced.missing.length || synced.unlisted.length ? 'warn' : 'ok'} small">
				The sync read {synced.records} nodes.
				{#if synced.missing.length}
					Missing on disk: {synced.missing.map((ref) => ref.path).join(', ')}.{/if}
				{#if synced.unlisted.length}
					Data that no list names: {synced.unlisted.join(', ')}.{/if}
				<button class="quiet" onclick={() => (synced = null)}>×</button>
			</div>
		{/if}
	</section>

	<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
	<div
		class="tree"
		data-testid="tree"
		role="tree"
		tabindex="0"
		aria-label="the nodes of the dataset"
		aria-activedescendant={chosen && known ? `node-${chosen}` : null}
		bind:this={box}
		bind:clientHeight={height}
		onscroll={() => (top = box.scrollTop)}
		onkeydown={keys}
		onwheel={free}
		ontouchmove={free}
		onpointerdown={free}
	>
		{#if tree.root}
			<div style:height="{shown.before}px"></div>
			{#each rows.slice(shown.first, shown.last) as row (row.key)}
				{@const one = row.node}
				<!-- svelte-ignore a11y_click_events_have_key_events -->
				<div
					class="node {row.mark?.tone ?? ''}"
					class:chosen={chosen === row.key}
					class:marked={Boolean(row.mark)}
					class:ghost={one.ghost}
					id="node-{row.key}"
					role="treeitem"
					tabindex="-1"
					aria-selected={chosen === row.key}
					aria-expanded={row.below ? !row.closed : null}
					aria-level={row.depth + 1}
					data-testid="tree-row"
					data-key={row.key}
					data-mark={row.mark?.text ?? null}
					style:padding-left="{row.depth * 14 + 4}px"
					onclick={() => (select({ node: row.key }), box.focus())}
				>
					<button
						class="caret"
						tabindex="-1"
						aria-label={row.closed ? 'open' : 'close'}
						onclick={(event) => (event.stopPropagation(), toggle(row.key))}
						style:visibility={row.below && !only ? 'visible' : 'hidden'}>{row.closed ? '▸' : '▾'}</button
					>
					<span class="dot {one.type}" class:hollow={one.state === 'no_data'}></span>
					<span class="name">{one.id ?? one.name}</span>
					<span class="muted small">{one.fractal?.role || one.type}</span>
					{#if one.state === 'no_data'}<span class="chip temp">no data</span>{/if}
					{#if row.mark}<span class="chip {row.mark.tone}" title={row.mark.title}>{row.mark.text}</span>{/if}
					<span class="grow"></span>
					{#if row.closed}
						<span class="muted small"
							>{row.below} inside{#if row.marked}<b class="inside"> · {row.marked} marked</b>{/if}</span
						>
					{/if}
					{#if one.owner}<span class="muted small owner">{one.owner}</span>{/if}
				</div>
			{/each}
			<div style:height="{shown.after}px"></div>
		{:else}
			<div class="muted">The dataset has no node record.</div>
		{/if}
	</div>

	{#if node}
		<!-- The record of a node holds its view: the user gives it the height that the view needs. -->
		<Handle vertical={false} label="the height of the record of the node" onmove={sizeDetail} />
	{/if}
	<aside
		class="side"
		class:below={Boolean(node)}
		class:sized={Boolean(node) && layout.detail !== null}
		data-testid="node-detail"
		bind:offsetHeight={side}
		style:height={node && layout.detail !== null ? `${layout.detail}px` : null}
	>
		{#if node}
			{#key chosen}
				<NodeDetail {node} mark={found.marks.get(chosen) ?? null} has={(key) => tree.byKey.has(key)} />
			{/key}
		{:else if chosen}
			<section class="muted small">The dataset has no node {chosen.replace(/\|$/, '').replace('|', ' · ')}.</section>
		{:else}
			<section class="muted small">Select a node to read its record. The arrow keys move in the tree.</section>
		{/if}
	</aside>
</div>

<style>
	.layout {
		display: flex;
		flex-direction: column;
		height: 100%;
		min-height: 0;
	}
	.top-part {
		flex: none;
		display: flex;
		flex-direction: column;
		gap: 5px;
		padding: 8px 10px 6px;
	}
	.kinds {
		display: flex;
		flex-wrap: wrap;
		gap: 2px 10px;
	}
	.lens {
		flex-wrap: wrap;
		gap: 6px 10px;
	}
	.lens select {
		max-width: 230px;
	}
	.words.stale {
		opacity: 0.55;
	}
	.tree {
		flex: 1;
		min-height: 60px;
		overflow: auto;
		padding: 0 6px 8px;
	}
	.tree:focus-visible {
		outline: 2px solid var(--accent-soft);
		outline-offset: -2px;
	}
	.node {
		display: flex;
		align-items: center;
		gap: 6px;
		height: 22px;
		border-radius: 4px;
		cursor: pointer;
		white-space: nowrap;
	}
	.node:hover {
		background: var(--page);
	}
	.node.marked {
		background: var(--accent-soft);
	}
	.node.marked.ok {
		background: var(--ok-soft);
	}
	.node.marked.warn {
		background: var(--warn-soft);
	}
	.node.marked.refuse {
		background: var(--refuse-soft);
	}
	.node.chosen {
		outline: 1.5px solid var(--accent);
		outline-offset: -1.5px;
	}
	.node.ghost .name {
		font-style: italic;
	}
	.node.ghost .dot {
		background: none;
		border-style: dashed;
	}
	.caret {
		border: none;
		background: none;
		padding: 0;
		width: 14px;
		color: var(--muted);
	}
	.dot {
		width: 9px;
		height: 9px;
		border-radius: 50%;
		background: var(--muted);
		border: 1.5px solid var(--muted);
		flex: none;
	}
	.dot.plate,
	.dot.collection {
		background: var(--ink);
		border-color: var(--ink);
	}
	.dot.image {
		background: var(--accent);
		border-color: var(--accent);
	}
	.dot.label {
		background: var(--ok);
		border-color: var(--ok);
	}
	.dot.table {
		background: var(--temp);
		border-color: var(--temp);
	}
	.dot.auxiliary {
		border-radius: 2px;
		background: var(--offer);
		border-color: var(--offer);
	}
	.dot.hollow {
		background: none;
	}
	.name {
		font-family: var(--mono);
		font-size: 12px;
	}
	.inside {
		color: var(--accent);
		font-weight: 500;
	}
	.owner {
		padding-right: 6px;
	}
	.side {
		flex: none;
		max-height: 48%;
		overflow: auto;
		border-top: 1px solid var(--line);
		padding: 10px;
	}
	/* Below the handle, which is the line. */
	.side.below {
		border-top: none;
	}
	/* The height that the user gave it: the tree keeps a few rows. */
	.side.sized {
		max-height: calc(100% - 170px);
	}
</style>
