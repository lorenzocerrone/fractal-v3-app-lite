<script>
	// The scans and the steps as a graph: an edge for each entry of `from`.
	import { flow, stepState } from './stores/workflow.svelte.js';

	// `selected`: the id of the scan or of the step in the editor.
	let { selected = null, onselect = () => {} } = $props();

	const COLUMN = 130;
	const ROW = 46;
	const WIDTH = 118;
	const HEIGHT = 30;

	const graph = $derived.by(() => {
		const draft = flow.draft;
		const nodes = [
			...(draft.scans || []).map((scan) => ({ id: scan.id, label: scan.id, scan: true })),
			...draft.steps.map((step) => ({
				id: step.id,
				label: step.name || step.id,
				temporary: step.temporary
			}))
		];
		const known = new Set(nodes.map((node) => node.id));
		const edges = [];
		for (const step of draft.steps) {
			const selections = [step.primary, ...Object.values(step.secondary || {})];
			const sources = new Set();
			for (const selection of selections) {
				for (const part of selection.related || [selection]) {
					for (const entry of part.from || []) {
						const expanded = entry.source ? draft.sources?.[entry.source] || [] : [entry];
						for (const one of expanded) {
							const name = one.scan ?? one.step;
							if (name && known.has(name) && name !== step.id) sources.add(name);
						}
					}
				}
			}
			for (const source of sources) edges.push({ from: source, to: step.id });
		}
		// The rank of a node: one more than the highest rank that it takes nodes from.
		const rank = new Map();
		for (const node of nodes) {
			const before = edges.filter((edge) => edge.to === node.id && rank.has(edge.from));
			rank.set(node.id, before.length ? Math.max(...before.map((edge) => rank.get(edge.from))) + 1 : 0);
		}
		const rows = new Map();
		for (const node of nodes) {
			// The ranks go down the page, because the graph is in a narrow column.
			const row = rows.get(rank.get(node.id)) || 0;
			rows.set(rank.get(node.id), row + 1);
			node.x = row * COLUMN + 8;
			node.y = rank.get(node.id) * ROW + 8;
		}
		const at = new Map(nodes.map((node) => [node.id, node]));
		return {
			nodes,
			edges: edges.map((edge) => ({ a: at.get(edge.from), b: at.get(edge.to) })),
			width: Math.max(1, ...rows.values()) * COLUMN,
			height: (Math.max(0, ...rank.values()) + 1) * ROW + 8
		};
	});

	const curve = ({ a, b }) => {
		const x1 = a.x + WIDTH / 2;
		const y1 = a.y + HEIGHT;
		const x2 = b.x + WIDTH / 2;
		const y2 = b.y;
		const middle = (y1 + y2) / 2;
		return `M${x1},${y1} C${x1},${middle} ${x2},${middle} ${x2},${y2}`;
	};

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

<svg width={graph.width} height={graph.height} role="img" aria-label="the steps as a graph">
	{#each graph.edges as edge}
		<path d={curve(edge)} class="edge" />
	{/each}
	{#each graph.nodes as node}
		<g
			transform="translate({node.x},{node.y})"
			class="node {tone(node)}"
			class:open={selected === node.id}
			class:temporary={node.temporary}
			role="button"
			tabindex="0"
			onclick={() => onselect(node.id)}
			onkeydown={(event) => event.key === 'Enter' && onselect(node.id)}
		>
			<rect width={WIDTH} height={HEIGHT} rx={node.scan ? 15 : 6} />
			<text x={WIDTH / 2} y={HEIGHT / 2 + 4} text-anchor="middle"
				>{node.label.length > 17 ? node.label.slice(0, 16) + '…' : node.label}</text
			>
		</g>
	{/each}
</svg>

<style>
	svg {
		display: block;
		max-width: 100%;
	}
	.edge {
		fill: none;
		stroke: #c3c8cf;
		stroke-width: 1.5;
	}
	.node {
		cursor: pointer;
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
</style>
