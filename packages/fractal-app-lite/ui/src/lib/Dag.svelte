<script>
	// The scans and the steps as a graph: an edge from each scan and each step that a
	// step reads from (through its filters and its sources too), drawn in layers.
	// An edge says what it carries: its colour is the type of the output, its line
	// the argument that it feeds (solid: primary; dashed: another; dotted: only
	// through a condition or a filter), a badge what is wrong with it. A
	// hover gives its words and lights its lineage; a click opens its argument.
	import { taskOf } from './stores/catalog.svelte.js';
	import { flow, stepState, stepCounts } from './stores/workflow.svelte.js';
	import { layout } from './workflow/layout.js';
	import { graphEdges, edgeKind, mainLink, linkProblem, worst, linkWords, lineage } from './workflow/edges.js';

	// `selected`: the id of the scan or of the step in the editor. `onopen(step,
	// argument)`: open the node argument of a step in the editor.
	let { selected = null, onselect = () => {}, onopen = () => {} } = $props();

	const WIDTH = 118;
	const HEIGHT = 30;
	const TYPES = ['image', 'label', 'table'];
	const KINDS = { primary: 'primary input', secondary: 'other input', indirect: 'condition or filter' };

	const graph = $derived.by(() => {
		const draft = flow.draft;
		const scans = new Map((draft.scans || []).map((scan) => [scan.id, scan]));
		const steps = new Map(draft.steps.map((step) => [step.id, step]));
		const nodeTask = (id) =>
			scans.has(id) ? taskOf(scans.get(id).task, 'scan_tasks') : steps.has(id) ? taskOf(steps.get(id).task) : null;
		const nodes = [
			...(draft.scans || []).map((scan) => ({ id: scan.id, label: scan.id, scan: true })),
			...draft.steps.map((step) => ({
				id: step.id,
				label: step.name || step.id,
				temporary: step.temporary
			}))
		];
		const label = new Map(nodes.map((node) => [node.id, node.label]));
		const found = graphEdges(draft);
		const drawn = layout(nodes, found, { width: WIDTH, height: HEIGHT });
		const byKey = new Map(found.map((edge) => [`${edge.from}\n${edge.to}`, edge]));
		const edges = drawn.edges.map((edge) => {
			const { links } = byKey.get(`${edge.from}\n${edge.to}`);
			const task = nodeTask(edge.to);
			const counts = stepCounts(edge.to);
			const main = mainLink(links);
			const type = nodeTask(main.from)?.outputs?.[main.output]?.type ?? null;
			const problem = worst(links.map((link) => linkProblem(link, counts, task?.secondary?.[link.argument])));
			return {
				...edge,
				key: `${edge.from}\n${edge.to}`,
				kind: edgeKind(links),
				type: TYPES.includes(type) ? type : 'other',
				problem,
				pending: counts?.final === false,
				argument: main.primary ? task?.primary?.name : main.argument,
				title: `${label.get(edge.from)} → ${label.get(edge.to)}`,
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
		return { ...drawn, edges };
	});

	// What the pointer or the focus is on: { node } or { edge }; and the nodes that
	// it lights: the whole lineage of a node, and for an edge what is upstream of
	// its start and downstream of its end.
	let hover = $state(null);
	const lit = $derived.by(() => {
		if (!hover) return null;
		if (hover.node) return lineage(graph.edges, hover.node);
		const edge = graph.edges.find((one) => one.key === hover.edge);
		if (!edge) return null;
		return new Set([...lineage(graph.edges, edge.from, 'up'), ...lineage(graph.edges, edge.to, 'down')]);
	});
	const dimNode = (id) => lit && !lit.has(id);
	const dimEdge = (edge) => lit && !(lit.has(edge.from) && lit.has(edge.to));

	// The words of the edge under the pointer or with the focus, beside it.
	// It holds the key of the edge, so its words follow the edits and the preview.
	let tip = $state(null); // { key, x, y }: x and y in the viewport
	// It goes to the other side of the pointer near the right or the bottom of the window.
	const tipAt = (edge, x, y) =>
		(tip = { key: edge.key, x, y, left: x > innerWidth - 330, up: y > innerHeight - 220 });
	const tipEdge = $derived(tip && graph.edges.find((one) => one.key === tip.key));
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

	const types = $derived([...new Set(graph.edges.map((edge) => edge.type))].sort());
	const kinds = $derived(Object.keys(KINDS).filter((kind) => graph.edges.some((edge) => edge.kind === kind)));

	function tone(node) {
		if (node.scan) return 'scan';
		const state = stepState(node.id);
		if (!state) return '';
		if (state.refused) return 'refuse';
		if (state.closed) return 'ok';
		if (state.jobs) return 'run';
		return 'wait';
	}
</script>

<svg width={graph.width} height={graph.height} role="group" aria-label="the steps as a graph">
	{#each graph.edges as edge (edge.key)}
		<g
			class="edge t-{edge.type} {edge.kind}"
			class:dim={dimEdge(edge)}
			class:lit={hover?.edge === edge.key}
			data-testid="dag-edge"
			data-edge="{edge.from}>{edge.to}"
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
			<path d="M{edge.end[0] - 3.5},{edge.end[1] - 6} L{edge.end[0] + 3.5},{edge.end[1] - 6} L{edge.end[0]},{edge.end[1]} Z" class="head" />
			<path d={edge.path} class="hit" />
			{#if edge.problem}
				<g class="badge {edge.problem.level}" transform="translate({edge.end[0]},{edge.end[1] - 15})">
					<circle r="7" />
					<text y="3.5" text-anchor="middle">{edge.problem.short}</text>
				</g>
			{/if}
		</g>
	{/each}
	{#each graph.nodes as node (node.id)}
		<g
			transform="translate({node.x},{node.y})"
			class="node {tone(node)}"
			class:open={selected === node.id}
			class:temporary={node.temporary}
			class:dim={dimNode(node.id)}
			role="button"
			tabindex="0"
			onclick={() => onselect(node.id)}
			onkeydown={(event) => pressed(event) && onselect(node.id)}
			onpointerenter={() => (hover = { node: node.id })}
			onpointerleave={() => (hover = null)}
		>
			<rect width={WIDTH} height={HEIGHT} rx={node.scan ? 15 : 6} />
			<text x={WIDTH / 2} y={HEIGHT / 2 + 4} text-anchor="middle"
				>{node.label.length > 17 ? node.label.slice(0, 16) + '…' : node.label}</text
			>
		</g>
	{/each}
</svg>

{#if graph.edges.length}
	<div class="legend small muted" aria-label="what the lines say">
		{#each types as type}
			<span class="key t-{type}"><svg width="16" height="8"><line x1="0" y1="4" x2="16" y2="4" /></svg>{type}</span>
		{/each}
		{#each kinds as kind}
			<span class="key {kind}"><svg width="16" height="8"><line x1="0" y1="4" x2="16" y2="4" /></svg>{KINDS[kind]}</span>
		{/each}
	</div>
{/if}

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
		{#if tipEdge.pending}<div class="muted" data-testid="dag-tip-pending">The counts are not final: a step before is not closed.</div>{/if}
		{#if tipEdge.argument}<div class="muted hint">click to open {tipEdge.argument}</div>{/if}
	</div>
{/if}

<style>
	svg {
		display: block;
	}
	.t-image {
		color: var(--type-image);
	}
	.t-label {
		color: var(--type-label);
	}
	.t-table {
		color: var(--type-table);
	}
	.t-other {
		color: var(--type-other);
	}
	.edge {
		cursor: pointer;
		outline: none;
		transition: opacity 0.12s;
	}
	.edge .line {
		fill: none;
		stroke: currentColor;
		stroke-width: 1.5;
	}
	.edge .head {
		fill: currentColor;
	}
	.edge .hit {
		fill: none;
		stroke: transparent;
		stroke-width: 10;
	}
	.secondary .line,
	.key.secondary line {
		stroke-dasharray: 5 3;
	}
	.indirect .line,
	.key.indirect line {
		stroke-dasharray: 1.5 3;
		stroke-linecap: round;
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
		fill: #fff;
		pointer-events: none;
	}
	.dim {
		opacity: 0.2;
	}
	.node {
		cursor: pointer;
		transition: opacity 0.12s;
	}
	.node rect {
		fill: var(--card);
		stroke: var(--line);
		stroke-width: 1.5;
	}
	.node text {
		font-size: 12px;
		fill: var(--ink);
		pointer-events: none;
	}
	.node.scan rect {
		fill: var(--offer-soft);
		stroke: var(--offer-soft);
	}
	.node.ok rect {
		fill: var(--ok-soft);
		stroke: var(--ok-soft);
	}
	.node.run rect {
		fill: var(--accent-soft);
		stroke: var(--accent-soft);
	}
	.node.refuse rect {
		fill: var(--refuse-soft);
		stroke: var(--refuse-soft);
	}
	.node.temporary rect {
		stroke: var(--temp);
		stroke-dasharray: 4 3;
	}
	.node.open rect {
		stroke: var(--accent);
		stroke-width: 2;
	}
	.legend {
		display: flex;
		flex-wrap: wrap;
		gap: 4px 10px;
		padding: 6px 8px 2px;
	}
	.key {
		display: inline-flex;
		align-items: center;
		gap: 4px;
	}
	.key line {
		stroke: currentColor;
		stroke-width: 1.5;
	}
	.key.primary,
	.key.secondary,
	.key.indirect {
		color: var(--muted);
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
