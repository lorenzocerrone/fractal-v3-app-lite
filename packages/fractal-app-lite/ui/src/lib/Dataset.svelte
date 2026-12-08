<script>
	// The nodes of the dataset as a tree, from the node records. A filled dot is a node
	// with its data, a hollow dot is a node whose data a clear removed.
	import { sync, forget, deleteNodes, view } from './stores/actions.js';
	import { catalog } from './stores/catalog.svelte.js';
	import { data } from './stores/data.svelte.js';
	import { page } from './stores/page.svelte.js';
	import { flow } from './stores/workflow.svelte.js';

	let chosen = $state(null); // the key of the node in the detail panel
	let collapsed = $state(new Set());
	let cascade = $state(null); // the nodes that a delete removes, before the delete
	let synced = $state(null);
	let opened = $state(null); // the path of the node that the viewer opened last
	const VIEWABLE = ['plate', 'well', 'image', 'label'];

	async function openViewer(path) {
		opened = null;
		if (await view(path)) opened = path;
	}

	const keyOf = (ref) => `${ref.path}|${ref.id ?? ''}`;

	const tree = $derived.by(() => {
		const children = new Map();
		let root = null;
		for (const node of data.nodes) {
			if (!node.parent) {
				root = node;
				continue;
			}
			const key = keyOf(node.parent);
			if (!children.has(key)) children.set(key, []);
			children.get(key).push(node);
		}
		const order = (a, b) =>
			Number(Boolean(a.id)) - Number(Boolean(b.id)) ||
			a.path.localeCompare(b.path, undefined, { numeric: true }) ||
			(a.id || '').localeCompare(b.id || '', undefined, { numeric: true });
		for (const list of children.values()) list.sort(order);
		return { root, children };
	});

	const byKey = $derived(new Map(data.nodes.map((node) => [keyOf(node), node])));
	const node = $derived(chosen ? byKey.get(chosen) : null);
	const kinds = $derived.by(() => {
		const count = {};
		for (const one of data.nodes) count[one.type] = (count[one.type] || 0) + 1;
		return Object.entries(count);
	});

	// What the open selection selects, and what the next run does to each node.
	const marked = $derived(
		new Set(
			(flow.highlight
				? flow.preview?.selected?.[flow.highlight.step]?.[flow.highlight.argument] || []
				: []
			).map(([path, id]) => keyOf({ path, id }))
		)
	);
	const fate = $derived.by(() => {
		const found = new Map();
		const preview = flow.preview?.preview;
		for (const [group, label] of [
			['deleted', 'the next run deletes it'],
			['not_seen', 'not seen by the last probe: the next run deletes it'],
			['overwrite', 'the next run creates it again'],
			['maybe_overwrite', 'the next run can delete it']
		]) {
			for (const ref of preview?.[group] || []) found.set(keyOf(ref), { group, label });
		}
		return found;
	});

	const highlights = $derived(
		Object.entries(flow.preview?.selected || {}).flatMap(([step, byArgument]) =>
			Object.keys(byArgument).map((argument) => ({ step, argument }))
		)
	);

	// A large dataset opens with the images closed.
	$effect(() => {
		if (data.nodes.length > 250 && collapsed.size === 0) {
			collapsed = new Set(
				data.nodes.filter((one) => one.type === 'well').map((one) => keyOf(one))
			);
		}
	});

	function toggle(key) {
		const next = new Set(collapsed);
		if (next.has(key)) next.delete(key);
		else next.add(key);
		collapsed = next;
	}

	async function askDelete() {
		const result = await deleteNodes([{ path: node.path, id: node.id }], true);
		cascade = result?.nodes ?? null;
	}

	async function confirmDelete() {
		await deleteNodes([{ path: node.path, id: node.id }], false);
		cascade = null;
		chosen = null;
	}
</script>

<div class="layout">
	<section class="card">
		<div class="row top">
			{#each kinds as [type, count]}<span class="chip">{count} {type}</span>{/each}
			<span class="grow"></span>
			<label class="row small muted"
				>mark
				<select
					value={flow.highlight ? `${flow.highlight.step}|${flow.highlight.argument}` : ''}
					onchange={(event) => {
						const [step, argument] = event.target.value.split('|');
						flow.highlight = step ? { step, argument } : null;
					}}
				>
					<option value="">nothing</option>
					{#each highlights as one}
						<option value="{one.step}|{one.argument}">{one.step} · {one.argument}</option>
					{/each}
				</select></label
			>
			<button
				disabled={Boolean(page.busy) || Boolean(page.working)}
				title="Read the dataset on disk again: the disk is authoritative"
				onclick={async () => (synced = await sync())}>{page.working === 'sync' ? 'Syncing…' : 'Sync'}</button
			>
		</div>
		{#if synced}
			<div class="notice {synced.missing.length || synced.unlisted.length ? 'warn' : 'ok'} small">
				The sync read {synced.records} nodes.
				{#if synced.missing.length}
					Missing on disk: {synced.missing.map((ref) => ref.path).join(', ')}.{/if}
				{#if synced.unlisted.length}
					Data that no list names: {synced.unlisted.join(', ')}.{/if}
			</div>
		{/if}
		{#if flow.highlight}
			<div class="muted small">
				{marked.size} nodes of <b>{flow.highlight.step} · {flow.highlight.argument}</b> are marked.
			</div>
		{/if}

		{#snippet row(one, depth)}
			{@const key = keyOf(one)}
			{@const below = tree.children.get(key) || []}
			{@const closed = collapsed.has(key)}
			<div
				class="node"
				class:chosen={chosen === key}
				class:marked={marked.has(key)}
				style="padding-left: {depth * 14 + 4}px"
				role="button"
				tabindex="0"
				onclick={() => ((chosen = key), (cascade = null))}
				onkeydown={(event) => event.key === 'Enter' && (chosen = key)}
			>
				<button
					class="caret"
					onclick={(event) => (event.stopPropagation(), toggle(key))}
					style:visibility={below.length ? 'visible' : 'hidden'}>{closed ? '▸' : '▾'}</button
				>
				<span class="dot {one.type}" class:hollow={one.state === 'no_data'}></span>
				<span class="name">{one.id ?? one.name}</span>
				<span class="muted small">{one.fractal?.role || one.type}</span>
				{#if one.state === 'no_data'}<span class="chip temp">no data</span>{/if}
				{#if fate.has(key)}
					<span class="chip {fate.get(key).group === 'overwrite' ? 'warn' : 'refuse'}" title={fate.get(key).label}
						>{fate.get(key).group.replace('_', ' ')}</span
					>
				{/if}
				<span class="grow"></span>
				{#if closed}<span class="muted small">{below.length} inside</span>{/if}
				{#if one.owner}<span class="muted small owner">{one.owner}</span>{/if}
			</div>
			{#if !closed}
				{#each below as child}{@render row(child, depth + 1)}{/each}
			{/if}
		{/snippet}

		<div class="tree">
			{#if tree.root}
				{@render row(tree.root, 0)}
			{:else}
				<div class="muted">The dataset has no node record.</div>
			{/if}
		</div>
	</section>

	<aside class="side">
		{#if node}
			<section class="card detail">
				<div class="row">
					<h3>{node.name}</h3>
					<span class="chip">{node.type}</span>
					{#if node.state === 'no_data'}<span class="chip temp">no data</span>{/if}
				</div>
				<dl>
					<dt>path</dt>
					<dd class="mono">{node.path}{node.id ? ` · ${node.id}` : ''}</dd>
					{#if node.owner}
						<dt>{node.provenance?.scan ? 'scan' : 'step'}</dt>
						<dd>{node.owner}{node.output ? ` · output ${node.output}` : ''}</dd>
					{/if}
					{#each Object.entries(node.fractal?.values || {}) as [name, value]}
						<dt>{name}</dt>
						<dd class="mono">{JSON.stringify(value)}</dd>
					{/each}
					{#if node.value}
						<dt>value</dt>
						<dd><pre>{JSON.stringify(node.value, null, 1)}</pre></dd>
					{/if}
					<dt>hash</dt>
					<dd class="mono" title={node.hash}>{node.hash.slice(0, 16)}…</dd>
					{#if node.provenance}
						<dt>task</dt>
						<dd>{node.provenance.task.package} · {node.provenance.task.name} {node.provenance.task.version}</dd>
						<dt>parameters</dt>
						<dd><pre>{JSON.stringify(node.provenance.parameters, null, 1)}</pre></dd>
					{/if}
					{#if node.job_mark}
						<dt>job</dt>
						<dd class="mono" title="run {node.job_mark.run}">{node.job_mark.job.slice(0, 13)}…</dd>
					{/if}
				</dl>
				{#if VIEWABLE.includes(node.type) && node.state !== 'no_data'}
					<div class="row">
						<button disabled={page.working === 'view'} onclick={() => openViewer(node.path)}>Open in napari</button>
						{#if opened === node.path}<span class="muted small" data-testid="viewer-opened"
								>napari opens on this machine: it can take a few seconds.</span
							>{/if}
					</div>
				{/if}
				{#if node.parent}
					{#if cascade}
						<div class="notice small">
							The delete removes {cascade.length} nodes: this node, each node inside it, each
							node that a job created from it, and the other nodes of their jobs.
							<div class="list mono">
								{#each cascade.slice(0, 12) as ref}<div>{ref.path}{ref.id ? ` · ${ref.id}` : ''}</div>{/each}
								{#if cascade.length > 12}<div>… and {cascade.length - 12} more</div>{/if}
							</div>
						</div>
						<div class="row">
							<button class="danger" disabled={Boolean(page.busy) || Boolean(page.working)} onclick={confirmDelete}
								>Delete {cascade.length} nodes</button
							>
							<button class="quiet" onclick={() => (cascade = null)}>cancel</button>
						</div>
					{:else}
						<button class="danger" disabled={Boolean(page.busy)} onclick={askDelete}>Delete…</button>
					{/if}
				{/if}
			</section>
		{:else}
			<section class="card muted">Select a node to read its record.</section>
		{/if}
		<section class="card">
			<div class="cap">the dataset</div>
			<div class="mono small folder">{catalog.datasets.find((one) => one.name === page.name)?.folder}</div>
			<button
				class="quiet danger"
				disabled={Boolean(page.busy)}
				title="Remove the dataset from the application. The folder stays as it is."
				onclick={() => confirm(`Forget the dataset ${page.name}? Its folder stays.`) && forget()}
				>Forget the dataset</button
			>
		</section>
	</aside>
</div>

<style>
	.layout {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 360px;
		gap: 16px;
		align-items: start;
	}
	.top {
		margin-bottom: 6px;
	}
	.tree {
		margin-top: 6px;
		max-height: calc(100vh - 210px);
		overflow: auto;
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
	.node.chosen {
		outline: 1.5px solid var(--accent);
		outline-offset: -1.5px;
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
	.owner {
		padding-right: 6px;
	}
	.side {
		display: flex;
		flex-direction: column;
		gap: 10px;
		position: sticky;
		top: 12px;
	}
	.detail {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	dl {
		display: grid;
		grid-template-columns: max-content 1fr;
		gap: 3px 10px;
		margin: 0;
	}
	dt {
		color: var(--muted);
	}
	dd {
		margin: 0;
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.list {
		margin-top: 4px;
	}
	.folder {
		overflow-wrap: anywhere;
		margin: 4px 0;
	}
</style>
