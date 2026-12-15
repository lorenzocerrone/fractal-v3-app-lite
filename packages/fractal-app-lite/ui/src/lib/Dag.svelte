<script module>
	// The place of the window (its zoom and its shift) that the person gave it, for
	// each workflow of the page: a graph that comes back finds it.
	const places = new Map();
</script>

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
	//
	// The graph is in a window that moves and zooms (board N): a drag or two fingers
	// move it, a mouse wheel or a pinch zooms at the pointer, the controls and + − 0
	// zoom, and the arrows go along the edges. `workflow/zoom.js` holds the logic.
	import { untrack } from 'svelte';
	import { taskOf } from './stores/catalog.svelte.js';
	import { flow, stepState, stepCounts } from './stores/workflow.svelte.js';
	import { STATES, STEP_COUNTS, GRAPH, GRAPH_LOOK, GRAPH_ZOOM, SCAN, TEMPORARY, OUTLINE, CHANGES } from './words.js';
	import { page } from './stores/page.svelte.js';
	import { StateChip, scanColour, stateColours, stepColour } from './ui/index.js';
	import { graphShape, drawShape, endShape, cardState, cardLines, cardHeight } from './workflow/graph.js';
	import { graphEdges, edgeKind, mainLink, linkProblem, worst, linkWords, lineage } from './workflow/edges.js';
	import { ZOOM, fitAll, frame, boxOf, opening, zoomTo, wheel, intoView, names, along, mapOf } from './workflow/zoom.js';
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
				// During a run, a step of the run has the petrol of what runs; else a step
				// with jobs in the next run.
				const running = Boolean(progress.active && now?.total);
				const ended = Boolean(progress.ended) && !scan;
				const card = {
					label: labelOf(id),
					colour: scan ? scanColour(id) : stepColour(steps.get(id).index, id),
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

	// The window: its size, and the room that the controls take at its top.
	const TOP = 40;
	let windowElement = $state(null);
	let roomWidth = $state(0);
	let roomHeight = $state(0);
	const view = $derived({ width: roomWidth, height: roomHeight, top: TOP });
	const card = $derived({ width: WIDTH, height });
	// The steps that run again (or run now, during a run), and their box.
	const again = $derived(new Set(nodes.filter((node) => node.next).map((node) => node.id)));
	const againBox = $derived(boxOf(drawn.nodes, again, card));

	// The place of the graph in the window: `{ k, tx, ty }`. Until the person moves it,
	// it is the place where the window opens, and follows the size of the window and
	// of the graph; after, it stays, for this workflow and the view that draws it: the
	// box around the window says which (`workflow-graph`, `run-graph`,
	// `changes-graph`), so that no view passes it.
	const box = $derived(windowElement?.parentElement?.closest('[data-testid]')?.dataset.testid ?? null);
	const key = $derived(`${page.name}\n${box ?? (marks ? 'changes' : 'workflow')}`);
	// `mode`: 'open' while it opens and nobody moved it; 'fit' after "Fit all", which
	// keeps the whole graph in the window as the window changes; 'kept' after any other
	// move.
	let place = $state({ k: 1, tx: 0, ty: 0 });
	let mode = $state('open');
	// A move of a control or of the keyboard glides; a drag and a wheel do not.
	let glide = $state(false);
	$effect.pre(() => {
		const kept = places.get(key);
		untrack(() => {
			mode = kept?.mode ?? 'open';
			if (kept) place = kept.place;
		});
	});
	$effect(() => {
		if (mode === 'kept' || !roomWidth || !roomHeight) return;
		const opened = mode === 'fit' ? fitAll(view, drawn) : opening(view, drawn, againBox);
		untrack(() => {
			if (opened.k === place.k && opened.tx === place.tx && opened.ty === place.ty) return;
			glide = false;
			place = opened;
			if (mode === 'fit') places.set(key, { place, mode });
		});
	});
	function moveTo(next, smooth = false, how = 'kept') {
		glide = smooth;
		place = next;
		mode = how;
		places.set(key, { place: next, mode: how });
	}
	const zoomBy = (factor) => moveTo(zoomTo(place, place.k * factor, view), true);
	const fit = () => moveTo(fitAll(view, drawn), true, 'fit');
	const fitNext = () => againBox && moveTo(frame(view, againBox), true);
	const full = () => moveTo(zoomTo(place, 1, view), true);

	// A drag of the background moves the graph; a card and an edge keep their click.
	let drag = $state(null);
	function down(event) {
		if (event.button !== 0 || event.target.closest('.card, .edge, .controls')) return;
		drag = { x: event.clientX, y: event.clientY, tx: place.tx, ty: place.ty };
		event.currentTarget.setPointerCapture(event.pointerId);
	}
	function dragged(event) {
		if (drag) moveTo({ ...place, tx: drag.tx + event.clientX - drag.x, ty: drag.ty + event.clientY - drag.y });
	}
	const up = () => (drag = null);
	// A wheel over the window is its own: it does not scroll the page. Svelte would
	// make it passive.
	$effect(() => {
		const element = windowElement;
		if (!element) return;
		const turned = (event) => {
			event.preventDefault();
			const box = element.getBoundingClientRect();
			moveTo(wheel(place, event, event.clientX - box.left, event.clientY - box.top));
		};
		element.addEventListener('wheel', turned, { passive: false });
		return () => element.removeEventListener('wheel', turned);
	});

	// The step with the focus of the keyboard: the graph moves to it. A focus of the
	// pointer does not move it, or the card would leave from under the click. A focus
	// scrolls the window by itself: that scroll goes, and the place takes it.
	let focused = $state(null);
	function focusIn(event) {
		const step = event.target.closest?.('.card')?.dataset.step ?? null;
		focused = step;
		if (!event.target.matches?.(':focus-visible')) return;
		const node = step ? drawn.nodes.find((one) => one.id === step) : null;
		const line = event.target.closest?.('.edge')?.dataset.edge;
		const edge = line ? edges.find((one) => `${one.from}>${one.to}` === line) : null;
		const box = node
			? [node.x, node.y, node.x + WIDTH, node.y + height]
			: edge
				? [edge.end[0] - 20, edge.end[1] - 20, edge.end[0] + 20, edge.end[1] + 20]
				: null;
		if (!box) return;
		const next = intoView(place, view, box);
		if (next.tx !== place.tx || next.ty !== place.ty) moveTo(next, true);
	}
	function unscroll() {
		windowElement.scrollLeft = 0;
		windowElement.scrollTop = 0;
	}
	// + − 0 zoom; the arrows go from a step along the edges, or to its neighbour.
	function keys(event) {
		if (event.ctrlKey || event.metaKey || event.altKey) return;
		if (event.key === '+' || event.key === '=') zoomBy(ZOOM.step);
		else if (event.key === '-' || event.key === '_') zoomBy(1 / ZOOM.step);
		else if (event.key === '0') full();
		else if (event.key.startsWith('Arrow') && event.target.closest('.card')) {
			const to = along(drawn, event.target.closest('.card').dataset.step, event.key, direction);
			if (to) windowElement.querySelector(`.card[data-step="${CSS.escape(to)}"]`)?.focus({ preventScroll: true });
		} else return;
		event.preventDefault();
	}

	// The names: never under 11 px. Under the zoom where they read, only the steps
	// that run again, the selected step and the step under the pointer or with the
	// focus have theirs, beside the card.
	const shown = $derived(names(place.k));
	// The hint at the foot of the window: the names that are dropped, else how many
	// steps run again; this only where the graph says the next run (not the changes,
	// not a run, not while a run goes on).
	const plan = $derived(!marks && !progress.active && !progress.ended);
	const hint = $derived(
		!shown.all ? GRAPH_ZOOM.dropped(Math.round(ZOOM.read * 100)) : plan ? GRAPH_ZOOM.again(again.size, workflow.steps.length) : null
	);
	// A kept name ends before the next rank, so two never overlap.
	const tagWidth = $derived(Math.max(0, (direction === 'right' ? WIDTH + CHANNEL : WIDTH) * place.k - 4));
	// A name breaks after an underscore rather than inside a word.
	const parts = (label) => label.split(/(?<=_)/);
	// The small map: the whole graph, the steps that run again in petrol, and the window
	// on it.
	const map = $derived(mapOf(drawn, place, view));
	const named = $derived(
		shown.all ? [] : nodes.filter((node) => again.has(node.id) || [selected, hover?.node, focused].includes(node.id))
	);
</script>

<!-- The window of the graph: it moves and zooms, and the legend under it stays in
     view. `data-zoom` and `data-names` are for the tests. Its keys and its drag are
     of the cards and the background in it: each card is a button. -->
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div
	class="window dag-window"
	class:dragging={drag}
	bind:this={windowElement}
	bind:clientWidth={roomWidth}
	bind:clientHeight={roomHeight}
	role="group"
	aria-label={GRAPH_ZOOM.window}
	data-testid="dag-window"
	data-zoom={place.k}
	data-names={shown.all ? 'all' : 'some'}
	onpointerdown={down}
	onpointermove={dragged}
	onpointerup={up}
	onpointercancel={up}
	onfocusin={focusIn}
	onfocusout={() => (focused = null)}
	onkeydown={keys}
	onscroll={unscroll}
>
	<!-- The controls first: the first stop of the keyboard in the window. -->
	<div class="controls" role="toolbar" aria-label={GRAPH_ZOOM.controls} data-testid="dag-controls">
		<button aria-label={GRAPH_ZOOM.zoomOut} title={GRAPH_ZOOM.zoomOut} data-testid="dag-zoom-out" disabled={place.k <= ZOOM.min} onclick={() => zoomBy(1 / ZOOM.step)}
			>−</button
		>
		<span class="percent" data-testid="dag-zoom">{GRAPH_ZOOM.zoom(Math.round(place.k * 100))}</span>
		<button aria-label={GRAPH_ZOOM.zoomIn} title={GRAPH_ZOOM.zoomIn} data-testid="dag-zoom-in" disabled={place.k >= ZOOM.max} onclick={() => zoomBy(ZOOM.step)}
			>+</button
		>
		<span class="rule"></span>
		<button title={GRAPH_ZOOM.fitTitle} data-testid="dag-fit" onclick={fit}>{GRAPH_ZOOM.fit}</button>
		<button title={GRAPH_ZOOM.fitNextTitle} data-testid="dag-fit-next" disabled={!againBox} onclick={fitNext}>{GRAPH_ZOOM.fitNext}</button>
		<button title={GRAPH_ZOOM.fullTitle} data-testid="dag-full" onclick={full}>{GRAPH_ZOOM.full}</button>
	</div>
	<div
		class="graph"
		class:glide
		class:few={!shown.all}
		style:width="{drawn.width}px"
		style:height="{drawn.height}px"
		style:transform="translate({place.tx}px, {place.ty}px) scale({place.k})"
		style:--lift={shown.lift}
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
					aria-label="{edge.title}, {GRAPH_LOOK.kinds[edge.kind]}: {edge.lines.map((line) => `${line.read} to ${line.feeds}`).join('; ')}{edge.problem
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
					<span class="name">{#each parts(node.label) as part, index}{#if index}<wbr />{/if}{part}{/each}</span>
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
	<!-- The names that stay under the zoom where names read: at 11 px, above their
	     card. The button of the card has its name already. -->
	{#each named as node (node.id)}
		<span
			class="tag"
			style:left="{place.tx + node.x * place.k}px"
			style:top="{place.ty + node.y * place.k}px"
			style:max-width="{tagWidth}px"
			aria-hidden="true"
			data-testid="dag-name"
			data-step={node.id}>{node.label}</span
		>
	{/each}
	{#if hint}<div class="foot" data-testid="dag-hint" data-count={shown.all ? again.size : null}>{hint}</div>{/if}
	<!-- The small map repeats what the window shows: no screen reader reads it. It
	     shows while a part of the graph is out of the window. -->
	{#if !map.whole}<div class="map" aria-hidden="true" data-testid="dag-map">
		<svg width={map.width} height={map.height}>
			{#each drawn.nodes as node (node.id)}
				<rect
					class:next={again.has(node.id)}
					x={node.x * map.scale}
					y={node.y * map.scale}
					width={WIDTH * map.scale}
					height={height * map.scale}
					rx="1"
				/>
			{/each}
			<rect
				class="seen"
				data-testid="dag-map-window"
				x={map.window.x}
				y={map.window.y}
				width={map.window.w}
				height={map.window.h}
				rx="2"
			/>
		</svg>
	</div>{/if}
</div>

{#if nodes.length}<DagLegend active={progress.active} ended={Boolean(progress.ended)} changes={marks ? { removed } : null} />{/if}

{#if tip && tipEdge}
	<div class="tip" role="tooltip" style="left: {tip.x}px; top: {tip.y}px; transform: translate({tip.left ? 'calc(-100% - 14px)' : '14px'}, {tip.up
			? 'calc(-100% - 14px)'
			: '14px'})" data-testid="dag-tip">
		<div class="title">{tipEdge.title}</div>
		<div class="muted" data-testid="dag-tip-kind" data-kind={tipEdge.kind}>{GRAPH_LOOK.kinds[tipEdge.kind]}</div>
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
	/* It takes the room that its box gives; the graph moves and zooms in it. */
	.window {
		flex: 1 1 auto;
		align-self: stretch;
		min-height: 0;
		position: relative;
		overflow: hidden;
		touch-action: none;
		cursor: grab;
	}
	.window.dragging {
		cursor: grabbing;
		user-select: none;
	}
	.graph {
		position: absolute;
		left: 0;
		top: 0;
		transform-origin: 0 0;
	}
	/* A move of a control or of the keyboard glides (none with reduced motion,
	   `app.css`). */
	.graph.glide {
		transition: transform 0.2s ease-out;
	}
	/* The controls of the zoom, at the top left, over the graph. */
	.controls {
		position: absolute;
		z-index: 1;
		left: 0;
		top: 0;
		display: flex;
		align-items: center;
		gap: 4px;
		padding: 3px;
		border: 1px solid var(--line);
		border-radius: var(--radius-lg);
		background: color-mix(in srgb, var(--card) 94%, transparent);
		cursor: default;
	}
	.controls button {
		height: 26px;
		min-width: 26px;
		padding: 0 8px;
		font-size: var(--text-sm);
	}
	.controls .percent {
		min-width: 40px;
		text-align: center;
		font-size: var(--text-sm);
		font-variant-numeric: tabular-nums;
		color: var(--muted);
	}
	.controls .rule {
		width: 1px;
		height: 16px;
		margin: 0 2px;
		background: var(--line);
	}
	/* The hint at the bottom left, and the small map at the bottom right: they let
	   the pointer through to the graph. */
	.foot,
	.map {
		position: absolute;
		bottom: 0;
		border: 1px solid var(--line);
		border-radius: var(--radius);
		background: color-mix(in srgb, var(--card) 94%, transparent);
		pointer-events: none;
	}
	.foot {
		left: 0;
		padding: 2px 8px;
		font-size: var(--text-sm);
		color: var(--muted);
	}
	.map {
		right: 0;
		padding: 5px;
		line-height: 0;
	}
	/* Not the drawing of the graph, which lies over its whole box. */
	.map svg {
		position: static;
		display: block;
		overflow: hidden;
	}
	.map rect {
		fill: var(--edge);
	}
	.map rect.next {
		fill: var(--accent);
	}
	.map rect.seen {
		fill: color-mix(in srgb, var(--accent) 10%, transparent);
		stroke: var(--accent);
		stroke-width: 1.5;
	}
	/* A name that stays under the zoom where names read: 11 px, above its card. */
	.tag {
		position: absolute;
		transform: translateY(calc(-100% - 2px));
		padding: 0 4px;
		border-radius: var(--radius-sm);
		background: color-mix(in srgb, var(--card) 90%, transparent);
		font-size: var(--text-xs);
		font-weight: var(--weight-bold);
		line-height: 15px;
		color: var(--ink);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		pointer-events: none;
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
	   its colour (the colour at --step-band on white, its line at --step-line), and under it what the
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
		background: color-mix(in srgb, var(--step) var(--step-band), var(--card));
		border-bottom: 1px solid color-mix(in srgb, var(--step) var(--step-line), var(--card));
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
		/* Never under 11 px: larger in the card as the zoom goes down. */
		font-size: calc(var(--text-sm) * var(--lift, 1));
		font-weight: var(--weight-bold);
		line-height: 1.2;
		color: var(--ink);
	}
	/* Under the zoom where names read, the names go: the ones that stay are beside the
	   card (`.tag`). */
	.few .name {
		opacity: 0;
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
	/* Runs next, or runs now: the petrol border, and the petrol fill on the state with
	   white words. A mark (changed, added): the pale petrol with its word. */
	/* Not the colour alone: a thick edge, and a mark in the corner. */
	.card.next {
		border: 3px solid var(--accent);
	}
	.card.next::after {
		content: '';
		position: absolute;
		top: 0;
		right: 0;
		border-style: solid;
		border-width: 0 11px 11px 0;
		border-color: transparent var(--accent) transparent transparent;
	}
	.card.next .band {
		padding-right: 14px;
	}
	.card.marked .state {
		background: var(--accent-soft);
		color: var(--ink);
		font-weight: var(--weight-bold);
	}
	/* Runs next: the petrol fill with white words (board U2-B). */
	.card.next .state {
		background: var(--accent);
		color: var(--card);
		font-weight: var(--weight-bold);
	}
	/* Every word and dot of the state is white on the petrol. */
	.card.next .state :global(.state-chip) {
		--text: var(--card);
		--strong: var(--card);
	}
	.card.next .state .temp {
		color: var(--card);
	}
	.card.next .state :global([data-state='torun']) {
		--text: var(--card);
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
