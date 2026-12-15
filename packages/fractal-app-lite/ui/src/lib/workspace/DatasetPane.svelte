<script>
	// The dataset of the project: its nodes as a tree or as the wells of a plate, and
	// a lens that marks the nodes of one question. A node that the person chooses goes
	// to the centre, with its record (`centre/NodeView.svelte`). The tree
	// holds each node that exists and, with a lens, the nodes that the next run
	// creates. The icon of a node says its type, in the colour of the step that made
	// it: faint for a node whose data a clear removed, dashed for a node that does not
	// exist yet. A node that a run of an agent made has the mark of the agent (A5). The
	// foot counts the nodes, and the ones that the next run makes again.
	import { untrack } from 'svelte';
	import { sync } from '../stores/actions.js';
	import { data } from '../stores/data.svelte.js';
	import { fold, layout, set } from '../stores/layout.svelte.js';
	import { lens } from '../stores/lens.svelte.js';
	import { page } from '../stores/page.svelte.js';
	import { nodeKey } from '../stores/query.js';
	import { history } from '../stores/runs.svelte.js';
	import { selection, select, inCentre, related } from '../stores/selection.svelte.js';
	import { flow } from '../stores/workflow.svelte.js';
	import { lensOf } from './lens.js';
	import { treeOf, rowsOf, above, windowOf } from './rows.js';
	import NodeDot from './NodeDot.svelte';
	import PlateView from '../plate/PlateView.svelte';
	import { planTotals } from '../run/runButton.js';
	import { Segmented, stepColour, stateColours } from '../ui/index.js';
	import { madeBy } from './made.js';
	import { agentRuns, agentOf } from './nodeAuthors.js';
	import AgentMark from '../agent/AgentMark.svelte';
	import { comparisonsHeld } from '../compare/store.svelte.js';
	import { SIDES } from '../compare/comparison.js';
	import { COMPARISON, DATASET, FOOT, NODE_AUTHOR, STATES } from '../words.js';

	let { selected = null } = $props(); // the step or the scan in the editor

	const ROW = 24; // the height of a row in pixels, as in the style below
	const chosen = $derived(selection.node); // the key of the node of the selection
	// The row of the node in the centre, and the rows of the nodes related to it (the
	// two sides of a comparison). Classes only: the look gives them a style.
	const centre = $derived(inCentre(selected));
	const near = $derived(related(selected).nodes);
	// A comparison in the centre: its two labels are marked A and B, by their paths.
	const lettered = $derived.by(() => {
		if (centre.kind !== 'comparison') return new Map();
		const one = comparisonsHeld()?.find((comparison) => comparison.id === centre.id);
		return new Map(one ? SIDES.map(({ key, letter }) => [one[key].node, letter]) : []);
	});
	let collapsed = $state(new Set());
	let synced = $state(null);
	let box = $state(null); // the element that scrolls the tree
	let top = $state(0);
	let height = $state(0);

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

	// The colour of the step that made a node (`made.js`). A scan, or no step: the
	// grey of a scan, the colour of the icon.
	function colourOf(node) {
		const at = madeBy(node, flow.draft?.steps || []);
		return at < 0 ? undefined : stepColour(at);
	}

	// The runs of an agent among the runs that the page holds: the nodes that they made
	// have its mark.
	const agents = $derived(agentRuns(history.runs));

	// A node goes to the centre: a click on its row or on its well, the keys.
	const show = (key) => select({ node: key, show: 'node' });

	// The mark of the lens on a row: a small box in the colour of the state that it
	// says (or of the lens: petrol, and green for what a step made), and its words.
	function markColours(mark) {
		const scale = mark.state ? STATES[mark.state]?.scale : null;
		const { strong, soft } = scale
			? stateColours(scale)
			: mark.tone === 'ok'
				? stateColours('exists')
				: mark.tone === 'temp'
					? stateColours('queued')
					: stateColours('new');
		return `--strong: ${strong}; --soft: ${soft}`;
	}

	// The nodes that the next run deletes and creates again, for the foot.
	const again = $derived(planTotals(flow.preview)?.overwrite ?? null);

	const kinds = $derived.by(() => {
		const count = {};
		for (const one of data.nodes) count[one.type] = (count[one.type] || 0) + 1;
		return Object.entries(count);
	});

	// The lenses: a segmented control. "Run" says the number of the run on the page.
	const options = $derived(
		['next', 'in', 'out', 'run', 'all'].map((value) => ({
			value,
			label: value === 'run' && history.run?.number ? `${DATASET.lenses.run.label} ${history.run.number}` : DATASET.lenses[value].label,
			title: DATASET.lenses[value].title
		}))
	);

	// The view: the tree, or the wells of the plates. The plate is there when the
	// dataset has one.
	const hasPlate = $derived(tree.root ? [...tree.byKey.values()].some((one) => one.type === 'plate') : false);
	const view = $derived(layout.datasetView === 'plate' && hasPlate ? 'plate' : 'tree');
	const views = $derived(
		['tree', 'plate'].map((value) => ({
			value,
			label: DATASET.views[value].label,
			title: DATASET.views[value].title,
			disabled: value === 'plate' && !hasPlate
		}))
	);
	// The jobs that the plate shows: of the run on the page, when it is the last run.
	const jobs = $derived(history.run && history.runs[0]?.run === history.run.run ? history.run.jobs || [] : []);
	// A failure of the framework: no job of the run is to blame, and no well is red.
	const blame = $derived(history.run?.error_kind !== 'framework');

	// A well of the plate opens in the tree: the well is the selection, and open.
	function openWell(key) {
		if (collapsed.has(key)) collapsed = new Set([...collapsed].filter((one) => one !== key));
		set('datasetView', 'tree');
		show(key);
	}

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

	// A comparison that comes to the centre: the nodes above its two labels open, and
	// the tree scrolls to A, one time. Then the tree is the person's again.
	const sides = $derived(
		[...lettered.keys()]
			.map((path) => data.nodes.find((one) => one.path === path && !one.id) ?? data.nodes.find((one) => one.path === path))
			.filter(Boolean)
			.map(nodeKey)
			.filter((key) => tree.byKey.has(key))
	);
	let shownComparison = null;
	$effect(() => {
		const id = centre.kind === 'comparison' ? centre.id : null;
		const keys = sides;
		untrack(() => {
			if (!id) shownComparison = null;
			if (!id || id === shownComparison || !keys.length) return;
			shownComparison = id;
			const closed = keys.flatMap((key) => above(tree, key)).filter((one) => collapsed.has(one));
			if (closed.length) collapsed = new Set([...collapsed].filter((one) => !closed.includes(one)));
			held = keys[0];
		});
	});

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
		const go = (index) => rows[index] && show(rows[index].key);
		if (event.key === 'ArrowDown') go(at + 1);
		else if (event.key === 'ArrowUp') go(Math.max(at - 1, 0));
		else if (event.key === 'Home') go(0);
		else if (event.key === 'End') go(rows.length - 1);
		else if (event.key === 'ArrowRight' && row) {
			if (row.closed) toggle(row.key);
			else if (row.below) go(at + 1);
		} else if (event.key === 'ArrowLeft' && row) {
			if (row.below && !row.closed && !only) toggle(row.key);
			else if (row.node.parent) show(nodeKey(row.node.parent));
		} else if (event.key === 'Escape' && chosen) select(selection.show === 'node' ? { node: null, show: null } : { node: null });
		else return free(); // a key that scrolls, for example
		event.preventDefault();
	}
</script>

<div class="layout" data-testid="dataset">
	<section class="top-part">
		<div class="row top">
			<h2 class="title">{DATASET.title}</h2>
			<span class="grow"></span>
			<Segmented
				options={views}
				value={view}
				size="sm"
				label={DATASET.viewsLabel}
				data-testid="dataset-view"
				data-value={view}
				onchange={(value) => set('datasetView', value)}
			/>
			<button
				class="sync"
				disabled={Boolean(page.busy) || Boolean(page.working)}
				title={DATASET.syncTitle}
				onclick={async () => (synced = await sync())}>{page.working === 'sync' ? DATASET.syncing : DATASET.sync}</button
			>
			<button class="quiet" title={DATASET.fold} aria-label={DATASET.fold} onclick={() => fold('dataset', true)}>⟩</button>
		</div>
		<div class="kinds muted small">
			{#each kinds as [type, count]}<span><NodeDot {type} />{DATASET.typeCount(count, type)}</span>{/each}
			{#if view === 'tree'}
				<span class="grow"></span>
				<label class="row step-colours" title={DATASET.stepColoursTitle}
					><input
						type="checkbox"
						checked={layout.stepColours}
						data-testid="step-colours"
						onchange={(event) => set('stepColours', event.target.checked)}
					/>{DATASET.stepColours}</label
				>
			{/if}
		</div>
		<div class="row lens">
			<!-- data-value: the lens, for a test. -->
			<Segmented
				{options}
				value={lens.kind}
				size="sm"
				label={DATASET.lensesLabel}
				data-testid="lens"
				data-value={lens.kind}
				onchange={(value) => {
					lens.kind = value;
					lens.argument = null;
				}}
			/>
			{#if lens.kind === 'in' && names.length > 1}
				<select
					class="small"
					aria-label={DATASET.nodeArgument}
					data-testid="lens-argument"
					value={argument ?? ''}
					onchange={(event) => (lens.argument = event.target.value || null)}
				>
					<option value="">{DATASET.argument}</option>
					{#each names as name}<option>{name}</option>{/each}
				</select>
			{/if}
			{#if lens.kind !== 'all' && view === 'tree'}
				<label class="row small" title={DATASET.onlyTitle}
					><input type="checkbox" bind:checked={lens.only} data-testid="lens-only" />{DATASET.only}</label
				>
			{/if}
		</div>
		{#if found.words}
			<!-- data-count: the marked nodes, for a test (the words are the lens's). -->
			<div class="small words" class:stale={flow.stale} data-testid="lens-words" data-count={found.marks.size}
				>{found.words}</div
			>
		{/if}
		{#each found.notes as note}
			<div class="small muted">{note}</div>
		{/each}
		{#if synced}
			<div class="notice {synced.missing.length || synced.unlisted.length ? 'warn' : 'ok'} small">
				{DATASET.syncRead(synced.records)}
				{#if synced.missing.length}
					{DATASET.syncMissing}: {synced.missing.map((ref) => ref.path).join(', ')}.{/if}
				{#if synced.unlisted.length}
					{DATASET.syncUnlisted}: {synced.unlisted.join(', ')}.{/if}
				<button class="quiet" title={DATASET.dismiss} aria-label={DATASET.dismiss} onclick={() => (synced = null)}>×</button>
			</div>
		{/if}
	</section>

	{#if view === 'plate'}
		<div class="plate-box">
			<PlateView {tree} marks={found.marks} {jobs} {blame} {chosen} onopen={openWell} />
		</div>
	{:else}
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
				{@const agent = agentOf(one, agents)}
				<!-- data-mark: the key of the state of the mark (lib/words.js), or the name
				     that the lens marks (an argument, an output, a run). -->
				<!-- svelte-ignore a11y_click_events_have_key_events -->
				<div
					class="node {row.mark?.tone ?? ''}"
					class:chosen={chosen === row.key}
					class:in-centre={centre.kind === 'node' && centre.id === row.key}
					class:centre-related={near.includes(row.key)}
					class:marked={Boolean(row.mark)}
					class:ghost={one.ghost}
					class:tinted={layout.stepColours && Boolean(colourOf(one))}
					style:--step={layout.stepColours ? colourOf(one) : null}
					id="node-{row.key}"
					role="treeitem"
					tabindex="-1"
					aria-selected={chosen === row.key}
					aria-expanded={row.below ? !row.closed : null}
					aria-level={row.depth + 1}
					data-testid="tree-row"
					data-key={row.key}
					data-mark={row.mark ? (row.mark.state ?? row.mark.text) : null}
					onclick={() => (show(row.key), box.focus())}
				>
					<!-- The guides of the depth: one line for each node above. -->
					<span class="guides" aria-hidden="true">{#each { length: row.depth } as _}<span></span>{/each}</span>
					<button
						class="caret"
						tabindex="-1"
						aria-label={row.closed ? 'open' : 'close'}
						onclick={(event) => (event.stopPropagation(), toggle(row.key))}
						style:visibility={row.below && !only ? 'visible' : 'hidden'}>{row.closed ? '▸' : '▾'}</button
					>
					<!-- The step that made the node: the colour of its icon, and its name at the right. -->
					<NodeDot type={one.type} hollow={one.state === 'no_data'} dashed={one.ghost} colour={colourOf(one)} full={layout.stepColours} />
					<span class="name" title={one.id ?? one.name} data-testid="tree-name">{one.id ?? one.name}</span>
					<span class="muted small kind">{one.fractal?.role || one.type}</span>
					{#if one.state === 'no_data'}<span class="chip temp" title={DATASET.noDataTitle}>{DATASET.noData}</span>{/if}
					<span class="grow"></span>
					{#if row.closed}
						<span class="muted small count"
							>{row.below} {DATASET.inside}{#if row.marked}<b class="inside"> · {row.marked} {DATASET.marked}</b>{/if}</span
						>
					{/if}
					{#if one.owner}<span class="muted small owner">{one.owner}</span>{/if}
					{#if agent}<span class="author"
							><span class="unseen">{`${NODE_AUTHOR.madeByRunOf} `}</span><AgentMark
								name={agent}
								title={NODE_AUTHOR.madeTitle(agent)}
								data-testid="tree-agent"
							/></span
						>{/if}
					{#if row.mark}<span class="mark" style={markColours(row.mark)} title={row.mark.title}
							>{row.mark.text}<span class="box" aria-hidden="true"></span></span
						>{/if}
					{#if !one.ghost && lettered.has(one.path)}
						<b class="side" title={COMPARISON.sideTitle(lettered.get(one.path))} data-testid="tree-side"
							data-side={lettered.get(one.path).toLowerCase()}>{lettered.get(one.path)}</b
						>
					{/if}
				</div>
			{/each}
			<div style:height="{shown.after}px"></div>
		{:else}
			<div class="muted empty">{DATASET.empty}</div>
		{/if}
	</div>
	{/if}

	<div class="foot">
		<span class="grow" data-testid="dataset-count" data-count={data.nodes.length}>{data.nodes.length} {DATASET.nodes}</span>
		{#if again !== null}
			<span class="box" aria-hidden="true"></span>
			<span title={FOOT.madeAgainTitle} data-count={again}>{FOOT.madeAgain} · {again}</span>
		{/if}
	</div>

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
	/* The count of each type, with its icon: what the shapes of the tree mean. */
	.kinds {
		display: flex;
		flex-wrap: wrap;
		gap: 2px 10px;
	}
	.kinds span {
		display: inline-flex;
		align-items: center;
		gap: 4px;
	}
	.step-colours {
		gap: 4px;
		cursor: pointer;
	}
	.lens {
		flex-wrap: wrap;
		gap: 6px 10px;
	}
	.top {
		min-height: 36px;
	}
	.title {
		margin: 0;
		font-size: var(--text-md);
		font-weight: var(--weight-title);
	}
	.sync {
		font-size: var(--text-sm);
		padding: 1px 8px;
	}
	.lens select {
		max-width: 230px;
	}
	.plate-box {
		flex: 1;
		min-height: 60px;
		overflow: auto;
	}
	.words.stale {
		opacity: 0.55;
	}
	.tree {
		flex: 1;
		min-height: 60px;
		overflow: auto;
		padding: 0 8px 8px;
	}
	.tree:focus-visible {
		outline: 2px solid var(--accent-soft);
		outline-offset: -2px;
	}
	/* A row of the tree, as in a browser of files: no line between the rows. */
	.node {
		display: flex;
		align-items: center;
		gap: 6px;
		height: 24px;
		padding: 0 6px 0 4px;
		border-radius: 4px;
		cursor: pointer;
		white-space: nowrap;
	}
	/* With "Step colours": the row takes the band of the step that made the node, as
	   the card of the step (board U1-C), and a bold contour in the colour of the step:
	   the band alone was weak, and two bands looked alike (the user, 2026-12-15). The
	   dark outline of the row that is chosen draws over it. */
	.node.tinted {
		background: color-mix(in srgb, var(--step) var(--step-band), var(--card));
		box-shadow: inset 0 0 0 2px var(--step);
	}
	.node:hover {
		background: var(--band);
	}
	.node.tinted:hover:not(.in-centre):not(.centre-related) {
		background: color-mix(in srgb, var(--step) var(--step-line), var(--card));
	}
	/* The guides of the depth: a thin line for each node above. */
	.guides {
		flex: none;
		align-self: stretch;
		display: flex;
		margin-right: -6px;
	}
	.guides span {
		width: 11px;
		margin-left: 5px;
		border-left: 1px solid var(--guide);
	}
	/* Selected: the dark border. In the centre: the dark border on the fill.
	   Related to the centre: the fill alone. */
	.node.chosen,
	.node.in-centre {
		outline: 1.5px solid var(--ink);
		outline-offset: -1.5px;
	}
	.node.in-centre,
	.node.centre-related {
		background: var(--centre);
	}
	.node.ghost .name {
		font-style: italic;
	}
	/* The mark of the lens: its words, and a small box in the colour of its state. */
	.mark {
		flex: none;
		display: inline-flex;
		align-items: center;
		gap: 5px;
		font-size: var(--text-xs);
		color: var(--muted);
	}
	.box {
		flex: none;
		width: 12px;
		height: 9px;
		border-radius: 2px;
		background: var(--soft, var(--accent-soft));
		border: 1.5px solid var(--strong, var(--accent));
	}
	/* A side of the comparison in the centre: its letter. */
	.side {
		flex: none;
		min-width: 12px;
		text-align: right;
		font-size: var(--text-sm);
		font-weight: var(--weight-title);
	}
	.caret {
		flex: none;
		border: none;
		background: none;
		padding: 0;
		width: 14px;
		color: var(--muted);
	}
	/* A row keeps to the width of the pane. The word of the type gives its room
	   first, then the name and the step get shorter: the marks stay whole. */
	.name {
		flex: 0 1 auto;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		font-family: var(--mono);
		font-size: 12px;
	}
	/* The word of the type is whole or not there: with no room for it, it goes to a
	   second line, which the box does not show. The dot says the type too. Its box
	   gives all its room before the name gives any: a name that lost a part of a
	   pixel would end in three dots. */
	.kind {
		flex: 0 1000000 auto;
		min-width: 0;
		display: flex;
		flex-wrap: wrap;
		height: 1.45em;
		overflow: hidden;
	}
	/* What keeps the first line as high as the box, so that the second is below it. */
	.kind::before {
		content: '';
		width: 0;
		height: 1.45em;
	}
	.node .chip,
	.count {
		flex: none;
	}
	.inside {
		color: var(--ink);
		font-weight: var(--weight-bold);
	}
	/* The mark of the agent whose run made the node. A long name of an agent gives way
	   with the word of the type and before the name of the node, as the word does (a
	   name that lost a part of a pixel would end in three dots): it is cut, at a third
	   of the row at most, and whole in the title of the mark. */
	.author {
		position: relative;
		flex: 0 100000 auto;
		min-width: 0;
		max-width: 33%;
		display: flex;
		font-size: 12px;
	}
	.author :global(.agent-mark) {
		display: block;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.author :global(.agent-mark .diamond) {
		display: inline-block;
		margin: 0 6px 1px 1px;
	}
	/* Words for a reader of the screen only. */
	.unseen {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}
	.owner {
		flex: 0 1 auto;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	/* The foot: the count of the nodes, and the mark of the nodes that the next run
	   makes again. */
	.foot {
		flex: none;
		display: flex;
		align-items: center;
		gap: 8px;
		height: 30px;
		padding: 0 14px;
		font-size: var(--text-sm);
		color: var(--muted);
	}
	.empty {
		margin: 0;
		padding: 14px 16px;
		text-align: center;
		text-wrap: balance;
		color: var(--muted);
		font-size: 12px;
	}
</style>
