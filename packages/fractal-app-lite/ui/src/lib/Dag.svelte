<script>
	// The scans and the steps as a graph: an edge from each scan and each step that a
	// step reads from (through its filters and its sources too), drawn in layers.
	// An edge says what it carries: the shape at its end is the type of the output (a
	// dot, a ring, a square; an arrowhead for another type), its line the argument
	// that it feeds (solid: primary; dashed: another; dotted: only through a
	// condition or a filter), a badge what is wrong with it. A hover gives its words
	// and lights its lineage; a click opens its argument.
	// A step is the card of the list: the square and the band in its colour, and what
	// the next run does for it; a scan is the grey card. During a run a card says the
	// jobs of its step that ended, of all of them.
	//
	// The graph is in two layers: the layout reads the shape of the workflow only
	// (`workflow/graph.js`), and the states, the run and the marks are laid over it,
	// so a live update never lays it out again.
	import { taskOf } from './stores/catalog.svelte.js';
	import { flow, stepState, stepCounts } from './stores/workflow.svelte.js';
	import { STATES, STEP_COUNTS, GRAPH, GRAPH_LOOK, SCAN, TEMPORARY, OUTLINE, CHANGES } from './words.js';
	import { StateChip, stateColours, stepColour } from './ui/index.js';
	import { graphShape, drawShape, endShape, cardState, cardLines, cardHeight } from './workflow/graph.js';
	import { graphEdges, edgeKind, mainLink, linkProblem, worst, linkWords, lineage } from './workflow/edges.js';
	import DagLegend from './DagLegend.svelte';

	// `workflow`: the workflow to draw. `progress`: a run, `{ active, steps }` of
	// `runProgress`; with `ended`, a run that ended, whose cards say what it did (done
	// of total, or the nodes that existed: `exist` in its step) and not the next run. `marks`: a mark by the id of a step, 'changed' or 'added'; null
	// for a graph with no marks. A graph with marks is a graph of the changes between
	// two workflows (board T8): a mark can be `{ mark, count }` ("changed · 2"), a step
	// with no mark says "same", a scan with no mark says what it says, and no card says
	// the next run. `removed`: the steps that it does not draw, for its legend.
	// `direction`: the way of the ranks, 'down' or 'right'. `selected`: the
	// id of the scan or of the step in the editor. `onopen(step, argument)`: open the
	// node argument of a step in the editor.
	let {
		workflow,
		progress = { active: false, steps: {} },
		marks = null,
		removed = 0,
		direction = 'down',
		selected = null,
		onselect = () => {},
		onopen = () => {}
	} = $props();

	const WIDTH = 118;
	// The space between two ranks, under the tallest card.
	const GAP = 34;
	// The channel between two ranks, from the right side of a card to the left side of
	// the next: the room of a curve, of the shape at its end and of a badge (T1).
	const CHANNEL = 28;
	const TYPES = ['image', 'label', 'table'];
	// Half the size of the shape at the end of an edge: it sits on the card, and the
	// badge of a problem above it.
	const END = 4.5;

	// What is laid over the layout: the names, the colours, the states and the run.
	const scans = $derived(new Map((workflow.scans || []).map((scan) => [scan.id, scan])));
	const steps = $derived(new Map(workflow.steps.map((step, index) => [step.id, { step, index }])));
	const nodeTask = (id) =>
		scans.has(id) ? taskOf(scans.get(id).task, 'scan_tasks') : steps.has(id) ? taskOf(steps.get(id).step.task) : null;
	const labelOf = (id) => (steps.has(id) ? steps.get(id).step.name || id : id);
	const notProbed = (id) =>
		(flow.preview?.check || []).some((reason) => reason.startsWith(`the scan ${id} has not probed`));

	// Each card, by the id of its scan or of its step: what it says, and how many
	// lines that takes.
	const cards = $derived(
		new Map(
			[...scans.keys(), ...steps.keys()].map((id) => {
				const scan = scans.has(id);
				const now = progress.steps?.[id] ?? null;
				// A graph of the changes can draw an old workflow: the preview of the draft
				// is not of it.
				const preview = scan || marks ? null : stepState(id);
				const marked = marks?.[id] ?? null;
				// During a run, a step of the run has the blue of what runs; else a step
				// with jobs in the next run.
				const running = Boolean(progress.active && now?.total);
				const ended = Boolean(progress.ended) && !scan;
				const card = {
					label: labelOf(id),
					colour: scan ? null : stepColour(steps.get(id).index),
					temporary: Boolean(steps.get(id)?.step.temporary),
					task: nodeTask(id),
					preview: ended ? null : preview,
					state: scan ? null : ended ? (now?.failed ? 'failed' : (now?.total ? now.done >= now.total : now?.exist) ? 'exists' : null) : cardState(progress.active, now, preview),
					now,
					running,
					ended,
					counted: running || Boolean(ended && now?.total),
					next: running || (!progress.active && !ended && (preview?.jobs || 0) > 0),
					mark: typeof marked === 'string' ? marked : (marked?.mark ?? (marks && !scan ? 'same' : null)),
					markCount: marked?.count ?? null
				};
				const keys = STEP_COUNTS.map((one) => one.key);
				return [id, { ...card, lines: cardLines({ ...card, running: card.counted || ended, scan, failed: now?.failed }, keys) }];
			})
		)
	);
	// The cards of a graph have one height, the one of the tallest: so a card says
	// all that the row of the list says, and the edges leave from its foot.
	const height = $derived(cardHeight(Math.max(1, ...[...cards.values()].map((card) => card.lines))));

	// The shape, and its layout: the layout runs again only when the shape changes
	// (`graphShape` is a string) or the height of the cards does, not at each edit
	// of a value or each live update.
	const found = $derived(graphEdges(workflow));
	const shape = $derived(graphShape(workflow, found));
	const drawn = $derived(drawShape(shape, { width: WIDTH, height, row: height + GAP, channel: CHANNEL, direction }));
	// The shape at the end of an edge is drawn pointing down, and turned to point right.
	const turn = $derived(direction === 'right' ? -90 : 0);
	const nodes = $derived(drawn.nodes.map((node) => ({ ...node, ...cards.get(node.id) })));

	const edges = $derived.by(() => {
		const byKey = new Map(found.map((edge) => [`${edge.from}\n${edge.to}`, edge]));
		return drawn.edges.map((edge) => {
			const { links } = byKey.get(`${edge.from}\n${edge.to}`);
			const task = nodeTask(edge.to);
			const counts = stepCounts(edge.to);
			const main = mainLink(links);
			const type = nodeTask(main.from)?.outputs?.[main.output]?.type ?? null;
			const problem = marks ? null : worst(links.map((link) => linkProblem(link, counts, task?.secondary?.[link.argument])));
			const known = TYPES.includes(type) ? type : 'other';
			return {
				...edge,
				key: `${edge.from}\n${edge.to}`,
				kind: edgeKind(links),
				type: known,
				shape: endShape(known),
				problem,
				pending: counts?.final === false,
				argument: main.primary ? task?.primary?.name : main.argument,
				title: `${labelOf(edge.from)} → ${labelOf(edge.to)}`,
				lines: links.map((link) => ({
					...linkWords(link, { primaryName: task?.primary?.name, counts }),
					// The argument, the relation and the counts as keys, for a test: the
					// words are above. `tally`: { one, many, none } of a secondary input.
					argument: link.primary ? null : link.argument,
					relation: link.type ?? null,
					tally: link.primary ? null : (counts?.secondary?.[link.argument]?.[link.relation] ?? null),
					problem: linkProblem(link, counts, task?.secondary?.[link.argument])
				}))
			};
		});
	});

	// What the pointer or the focus is on: { node } or { edge }; and the nodes that
	// it lights: the whole lineage of a node, and for an edge what is upstream of
	// its start and downstream of its end.
	let hover = $state(null);
	const lit = $derived.by(() => {
		if (!hover) return null;
		if (hover.node) return lineage(edges, hover.node);
		const edge = edges.find((one) => one.key === hover.edge);
		if (!edge) return null;
		return new Set([...lineage(edges, edge.from, 'up'), ...lineage(edges, edge.to, 'down')]);
	});
	const dimNode = (id) => lit && !lit.has(id);
	const dimEdge = (edge) => lit && !(lit.has(edge.from) && lit.has(edge.to));

	// The words of the edge under the pointer or with the focus, beside it.
	// It holds the key of the edge, so its words follow the edits and the preview.
	let tip = $state(null); // { key, x, y }: x and y in the viewport
	// It goes to the other side of the pointer near the right or the bottom of the window.
	const tipAt = (edge, x, y) =>
		(tip = { key: edge.key, x, y, left: x > innerWidth - 330, up: y > innerHeight - 220 });
	const tipEdge = $derived(tip && edges.find((one) => one.key === tip.key));
	const tipBeside = (edge, element) => {
		const box = element.getBoundingClientRect();
		tipAt(edge, box.right, box.top + box.height / 2);
	};
	function enterEdge(edge, event) {
		hover = { edge: edge.key };
		if (event.type === 'focus') tipBeside(edge, event.currentTarget);
		else tipAt(edge, event.clientX, event.clientY);
	}
	function leave() {
		hover = null;
		tip = null;
	}
	// The pointer leaves an edge with the focus: the words stay, beside the edge.
	const leaveEdge = (edge, event) =>
		event.currentTarget === document.activeElement ? tipBeside(edge, event.currentTarget) : leave();
	// Enter and Space press a button; Space would scroll the page too.
	function pressed(event) {
		if (event.key !== 'Enter' && event.key !== ' ') return false;
		event.preventDefault();
		return true;
	}
	const open = (edge) => edge.argument && onopen(edge.to, edge.argument);

	// The `data-state` of a count is the key that the tests read ("torun"), and it
	// takes the place of the chip's own: the colours of the scale go inline, as in
	// the list.
	const chipColours = (scale) => {
		const { strong, soft } = stateColours(scale);
		return `--strong: ${strong}; --soft: ${soft}`;
	};
	const scaleOf = (state) => (state ? STATES[state]?.scale : null) ?? null;
	const titleOf = (node) => {
		const counts = STEP_COUNTS.filter((one) => node.preview?.[one.key]).map((one) => `${node.preview[one.key]} ${one.word}`);
		return [
			node.label,
			node.state ? STATES[node.state]?.label : '',
			node.counted ? GRAPH.progress(node.now.done + node.now.failed, node.now.total) : counts.join(', '),
			node.now?.failed ? GRAPH.failed(node.now.failed) : '',
			node.temporary ? TEMPORARY.label : ''
		]
			.filter(Boolean)
			.join(' · ');
	};
</script>

<!-- The window of the graph: it scrolls when the graph is larger, so the legend
     under it stays in view. -->
<div class="window" data-testid="dag-window">
	<div
		class="graph"
		style:width="{drawn.width}px"
		style:height="{drawn.height}px"
		role="group"
		aria-label={GRAPH_LOOK.label}
		data-direction={direction}
	>
		<svg width={drawn.width} height={drawn.height}>
			{#each edges as edge (edge.key)}
				{@const [x, y] = edge.end}
				<g
					class="edge t-{edge.type} {edge.kind}"
					class:dim={dimEdge(edge)}
					class:lit={hover?.edge === edge.key}
					data-testid="dag-edge"
					data-edge="{edge.from}>{edge.to}"
					data-type={edge.type}
					role="button"
					tabindex="0"
					aria-label="{edge.title}: {edge.lines.map((line) => `${line.read} to ${line.feeds}`).join('; ')}{edge.problem
						? `; ${edge.problem.text}`
						: ''}"
					onpointerenter={(event) => enterEdge(edge, event)}
					onpointermove={(event) => tipAt(edge, event.clientX, event.clientY)}
					onpointerleave={(event) => leaveEdge(edge, event)}
					onfocus={(event) => enterEdge(edge, event)}
					onblur={leave}
					onclick={() => open(edge)}
					onkeydown={(event) => pressed(event) && open(edge)}
				>
					<path d={edge.path} class="line" />
					<!-- The end, on the card: the shape of the type, or the arrowhead. -->
					<g class="head" data-testid="dag-end" data-shape={edge.shape} transform="translate({x},{y}) rotate({turn})">
						{#if edge.shape === 'dot'}
							<circle cy={-END} r={END} />
						{:else if edge.shape === 'ring'}
							<circle cy={-END} r={END - 0.5} class="ring" />
						{:else if edge.shape === 'square'}
							<rect x={-END} y={-2 * END} width={2 * END} height={2 * END} rx="1" />
						{:else}
							<path d="M-3.5,-6 L3.5,-6 L0,0 Z" />
						{/if}
					</g>
					<path d={edge.path} class="hit" />
					{#if edge.problem}
						<!-- The badge, on the line before the end. -->
						<g
							class="badge {edge.problem.level}"
							transform={direction === 'right' ? `translate(${x - 2 * END - 10},${y})` : `translate(${x},${y - 2 * END - 10})`}
						>
							<circle r="7" />
							<text y="3.5" text-anchor="middle">{edge.problem.short}</text>
						</g>
					{/if}
				</g>
			{/each}
		</svg>
		{#each nodes as node (node.id)}
			<button
				class="card"
				class:scan={node.scan}
				class:next={node.next}
				class:marked={node.mark && node.mark !== 'same'}
				class:open={selected === node.id}
				class:temporary={node.temporary}
				class:dim={dimNode(node.id)}
				style:left="{node.x}px"
				style:top="{node.y}px"
				style:height="{height}px"
				style:--step={node.colour}
				data-testid="dag-node"
				data-step={node.id}
				data-state={scaleOf(node.state)}
				data-done={node.counted ? node.now.done + node.now.failed : null}
				data-total={node.counted ? node.now.total : null}
				data-failed={node.now?.failed || null}
				data-mark={node.mark}
				aria-current={selected === node.id ? 'true' : undefined}
				title={titleOf(node)}
				onclick={() => onselect(node.id)}
				onpointerenter={() => (hover = { node: node.id })}
				onpointerleave={() => (hover = null)}
			>
				<span class="band">
					<span class="square"></span>
					<span class="name">{node.label}</span>
				</span>
				<span class="state">
					{#if !node.task}
						<span class="refuse">{OUTLINE.noTask}</span>
					{:else if node.mark}
						<span data-testid="dag-mark" data-count={node.markCount}
							>{node.markCount ? CHANGES.changedCount(node.markCount) : (CHANGES.marks[node.mark] ?? node.mark)}</span
						>
					{:else if node.scan}
						{#if notProbed(node.id)}<span class="warn" data-state="unscanned">{SCAN.unscanned.label}</span>
						{:else}<span class="ok" data-state="scanned">{SCAN.scanned.label}</span>{/if}
					{:else if node.counted}
						<span data-testid="dag-progress">{GRAPH_LOOK.done(node.now.done + node.now.failed, node.now.total)}</span>
					{:else if node.ended}
						{#if node.now?.exist}<StateChip state="exists" quiet count={node.now.exist} data-state="exists" data-count={node.now.exist}
								>{STATES.exists.word}</StateChip
							>{:else}<span>{GRAPH_LOOK.waiting}</span>{/if}
					{:else if node.preview}
						{#each STEP_COUNTS as one (one.key)}
							{#if node.preview[one.key]}<StateChip state={STATES[one.state].scale} quiet count={node.preview[one.key]} data-state={one.state} data-count={node.preview[one.key]} style={chipColours(STATES[one.state].scale)}
									>{one.word}</StateChip
								>{/if}
						{/each}
						{#if !STEP_COUNTS.some((one) => node.preview[one.key])}<span data-state="none">{STATES.none.label}</span>{/if}
					{:else}
						<span>{GRAPH_LOOK.waiting}</span>
					{/if}
					{#if node.now?.failed}<StateChip state="failed" quiet count={node.now.failed} data-testid="dag-failed" data-count={node.now.failed}
							>{STATES.failed.word}</StateChip
						>{/if}
					{#if node.temporary}<span class="temp" data-testid="dag-intermediate">{TEMPORARY.label}</span>{/if}
				</span>
			</button>
		{/each}
	</div>
</div>

{#if nodes.length}<DagLegend active={progress.active} ended={Boolean(progress.ended)} changes={marks ? { removed } : null} />{/if}

{#if tip && tipEdge}
	<div class="tip" role="tooltip" style="left: {tip.x}px; top: {tip.y}px; transform: translate({tip.left ? 'calc(-100% - 14px)' : '14px'}, {tip.up
			? 'calc(-100% - 14px)'
			: '14px'})" data-testid="dag-tip">
		<div class="title">{tipEdge.title}</div>
		{#each tipEdge.lines as line}
			<div class="link" data-testid="dag-tip-link" data-read={line.read} data-argument={line.argument} data-relation={line.relation}>
				<div><span class="mono">{line.read}</span> → {line.feeds}</div>
				{#if line.count}<div
						class="muted"
						data-testid="dag-tip-count"
						data-one={line.tally?.one ?? 0}
						data-many={line.tally?.many ?? 0}
						data-none={line.tally?.none ?? 0}>{line.count}</div
					>{/if}
				{#if line.problem}<div class={line.problem.level} data-testid="dag-tip-problem" data-level={line.problem.level}
						>{line.problem.text}</div
					>{/if}
			</div>
		{/each}
		{#if tipEdge.pending}<div class="muted" data-testid="dag-tip-pending" title={GRAPH.pending}>{GRAPH.approx} {GRAPH.pending}</div>{/if}
		{#if tipEdge.argument}<div class="muted hint">{GRAPH.open(tipEdge.argument)}</div>{/if}
	</div>
{/if}

<style>
	/* It takes the room that its box gives, and the graph sits in its middle. */
	.window {
		flex: 1 1 auto;
		align-self: stretch;
		min-height: 0;
		display: flex;
		overflow: auto;
	}
	.graph {
		flex: none;
		position: relative;
		margin: auto;
	}
	svg {
		position: absolute;
		inset: 0;
		display: block;
	}
	/* An edge is in the soft ink: the shape at its end says the type, its line what
	   it feeds. */
	.edge {
		cursor: pointer;
		outline: none;
		color: var(--muted);
		transition: opacity 0.12s;
	}
	.edge .line {
		fill: none;
		stroke: currentColor;
		stroke-width: 1.5;
		stroke-linecap: round;
	}
	.edge .head {
		fill: currentColor;
	}
	.edge .head .ring {
		fill: var(--card);
		stroke: currentColor;
		stroke-width: 1.8;
	}
	.edge .hit {
		fill: none;
		stroke: transparent;
		stroke-width: 10;
	}
	.secondary .line {
		stroke-dasharray: 5 5;
	}
	.indirect .line {
		stroke-dasharray: 1.5 3;
	}
	.edge.lit,
	.edge:focus-visible {
		color: var(--ink);
	}
	.edge.lit .line,
	.edge:focus-visible .line {
		stroke-width: 2.75;
	}
	.badge circle {
		stroke: var(--card);
		stroke-width: 1.5;
	}
	.badge.refuse circle {
		fill: var(--refuse);
	}
	.badge.warn circle {
		fill: var(--warn);
	}
	.badge text {
		font-size: 10px;
		font-weight: 600;
		fill: var(--card);
		pointer-events: none;
	}
	.dim {
		opacity: 0.2;
	}
	/* A step is the card of the list, turned: its square and its name on a band in
	   its colour (the colour at 9% on white, its line at 25%), and under it what the
	   next run does. A scan is the grey card. */
	.card {
		--step: var(--offer);
		position: absolute;
		width: 118px;
		box-sizing: border-box;
		display: flex;
		flex-direction: column;
		padding: 0;
		text-align: left;
		border: 1px solid var(--edge);
		border-radius: var(--radius);
		background: var(--card);
		overflow: hidden;
		transition: opacity 0.12s;
	}
	.card:hover:not(.next):not(.open) {
		border-color: var(--muted);
	}
	.band {
		flex: none;
		height: 41px;
		box-sizing: border-box;
		display: flex;
		align-items: center;
		gap: 7px;
		padding: 0 8px;
		background: color-mix(in srgb, var(--step) 9%, var(--card));
		border-bottom: 1px solid color-mix(in srgb, var(--step) 25%, var(--card));
	}
	.square {
		flex: none;
		width: 9px;
		height: 9px;
		border-radius: 2px;
		background: var(--step);
	}
	/* An intermediate step: the square is hollow and dashed. */
	.card.temporary .square {
		background: none;
		border: 1.5px dashed var(--step);
	}
	.name {
		min-width: 0;
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		overflow: hidden;
		overflow-wrap: anywhere;
		font-size: var(--text-sm);
		font-weight: var(--weight-bold);
		line-height: 1.2;
		color: var(--ink);
	}
	/* The state: one line for each thing that it says, as the row of the list. */
	.state {
		flex: 1;
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		justify-content: center;
		padding: 0 8px;
		line-height: 18px;
		white-space: nowrap;
		font-size: var(--text-sm);
		font-variant-numeric: tabular-nums;
		color: var(--muted);
	}
	.state > :global(*) {
		max-width: 100%;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.state :global(.state-chip) {
		font-size: var(--text-sm);
		line-height: 18px;
	}
	.state .ok {
		color: var(--state-exists);
	}
	.state .warn {
		color: var(--state-blocked);
	}
	.state .refuse {
		color: var(--state-failed);
	}
	.state :global(.state-chip[data-state='refused']) {
		--text: var(--state-failed);
	}
	.state .temp {
		color: var(--temp);
		font-size: var(--text-xs);
	}
	/* Runs next, or runs now: the blue border, and the pale blue fill on the state
	   with dark words. A mark (changed, added): the pale blue with its word. */
	.card.next {
		border: 1.5px solid var(--accent);
	}
	.card.next .state,
	.card.marked .state {
		background: var(--accent-soft);
		color: var(--ink);
		font-weight: var(--weight-bold);
	}
	.card.next .state :global([data-state='torun']) {
		--text: var(--ink);
		font-weight: var(--weight-bold);
	}
	.card.next .state :global([data-state='torun'] .dot) {
		display: none;
	}
	/* Selected: the dark border. */
	.card.open {
		border: 1.5px solid var(--ink);
	}
	.tip {
		position: fixed;
		z-index: 20;
		max-width: 300px;
		padding: 6px 8px;
		display: flex;
		flex-direction: column;
		gap: 4px;
		background: var(--card);
		border: 1px solid var(--line);
		border-radius: 6px;
		box-shadow: 0 4px 14px rgb(0 0 0 / 0.12);
		font-size: 12px;
		pointer-events: none;
	}
	.tip .title {
		font-weight: 600;
	}
	.tip .mono {
		font-family: var(--mono);
	}
	.tip .refuse {
		color: var(--refuse);
	}
	.tip .warn {
		color: var(--warn);
	}
	.tip .hint {
		font-style: italic;
	}
</style>
