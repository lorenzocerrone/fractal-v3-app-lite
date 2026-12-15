<script module>
	// The last reason that the server gave for one node, past the reasons of the
	// preview: the view of a node that comes back to the centre does not ask again.
	let remembered = null; // { key, reason }
</script>

<script>
	// One node of the dataset in the centre (boards H, L, T5 and T6): its name and its
	// state, the strip of its facts, its preview, what made it with its parameters then
	// and in the workflow now, its runs, and the rest of its record. Each name of a
	// step, of a run and of a node is a link to it. Its runs are the runs of the step
	// that made it on its primary node, as the server lists them (W3). A node that a run
	// of an agent made says who started the run, with the mark of the agent (A5).
	import { untrack } from 'svelte';
	import { api } from '../api.js';
	import { deleteNodes, view } from '../stores/actions.js';
	import { data } from '../stores/data.svelte.js';
	import { page, path } from '../stores/page.svelte.js';
	import { nodeKey } from '../stores/query.js';
	import { history } from '../stores/runs.svelte.js';
	import { select, openRun } from '../stores/selection.svelte.js';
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
	import LinkButton from '../run/LinkButton.svelte';
	import AgentMark from '../agent/AgentMark.svelte';
	import Preview, { hasPreview } from '../preview/Preview.svelte';
	import { StateChip, scanColour, stepColour, stateColours } from '../ui/index.js';
	import { TONE } from '../run/words.js';
	import {
		NODE_RECORD as WORDS,
		NODE_VIEW,
		NODE_RUNS,
		NODE_AUTHOR,
		ACTIONS,
		FOOT,
		STATES,
		REASONS,
		runStateOf,
		runStateLabel
	} from '../words.js';
	import { madeBy, inputsOf } from './made.js';
	import { reasonOf, thenAndNow } from '../run/reasons.js';
	import { agentOfNode } from './nodeAuthors.js';
	import { absolutePath, rootOf } from './nodePath.js';
	import { catalog } from '../stores/catalog.svelte.js';
	import { runsQuery, runsSignature, jobsOf, stepsOf, readDelay, runRows, renameOf } from './nodeRuns.js';

	// `node`: a node record, or a node that the next run creates (`ghost`). `marks`:
	// what the next run does to each node, by its key (`lensOf` of the lens "next").
	// `has`: whether a key is a node of the dataset.
	let { node, marks = new Map(), has = () => false } = $props();

	let cascade = $state(null); // the nodes that a delete removes, before the delete
	let opened = $state(false); // napari opened this node

	const where = (ref) => `${ref.path}${ref.id ? ` · ${ref.id}` : ''}`;
	// The folder of the dataset on the machine of the runner: the path of the node is
	// shown from it, whole, and "Copy" takes it.
	const folder = $derived(catalog.datasets.find((one) => one.name === page.name)?.folder ?? null);
	const root = $derived(rootOf(folder));
	const absolute = $derived(absolutePath(folder, node.path));
	let copied = $state(false);
	async function copyPath() {
		try {
			await navigator.clipboard.writeText(absolute);
			copied = true;
			setTimeout(() => (copied = false), 1500);
		} catch {
			copied = false;
		}
	}
	const when = (text) => (text ? new Date(text).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' }) : '');
	const steps = $derived(flow.draft?.steps || []);
	const isScan = $derived(Boolean(node.provenance?.scan) || Boolean(flow.draft?.scans.some((one) => one.id === node.owner)));
	const inWorkflow = (id) => Boolean(steps.some((one) => one.id === id) || flow.draft?.scans.some((one) => one.id === id));

	// The step that made the node: its colour and its name. A scan has the grey of a scan.
	const place = $derived(isScan ? -1 : madeBy(node, steps));
	const colour = $derived(place >= 0 ? stepColour(place, steps[place].id) : scanColour(isScan ? node.owner : null));
	const maker = $derived(place >= 0 ? steps[place] : null);
	const makerName = $derived(maker ? maker.name || maker.id : (node.owner ?? null));
	const makerId = $derived(maker?.id ?? (node.owner && inWorkflow(node.owner) ? node.owner : null));

	// What the next run does to the node, and to each of its inputs.
	const fate = $derived(marks.get(nodeKey(node)) ?? null);
	const fateWord = (mark) => (mark.state === 'rerun' ? FOOT.madeAgain : mark.text);
	// Its colours: the ones of its state in the scale of the page, as the tree has them.
	function fateColours(mark) {
		const { strong, soft } = stateColours(STATES[mark.state]?.scale);
		return `--strong: ${strong}; --soft: ${soft}`;
	}

	// The run of the node, when the page has it in its list.
	const run = $derived(node.job_mark && !isScan ? history.runs.find((one) => one.run === node.job_mark.run) : null);
	const from = $derived(inputsOf(node));

	// All the runs of the node (W3): the server lists the runs of the step that made it
	// on its primary node. The page reads them when the node shows, and again when a
	// run starts or ends, a job of the step of the node ends in a run that goes on, or
	// the saved workflow changes (a rename: the server says it of the saved workflow);
	// a later read drops the answer of an earlier one. While a run goes on, one read
	// every two seconds at most, and the last change is read. Until the first answer,
	// the run of the page that made the node.
	let told = $state(null); // { key, answer }: the answer of the last read
	let last = 0; // when the last read went
	const nodeJobs = $derived(jobsOf(told?.answer));
	const nodeSteps = $derived(stepsOf(told?.answer));
	const active = $derived(history.runs.some((one) => one.state === 'active'));
	const runsKey = $derived(
		node.ghost || isScan || !page.name
			? null
			: `${page.name}|${node.job_mark?.job ?? ''}|${flow.revision ?? ''}|${runsSignature(history.runs, history.run?.jobs, nodeJobs, nodeSteps)}`
	);
	$effect(() => {
		const key = runsKey;
		if (key === null) return;
		const query = untrack(() => path(`/nodes/runs${runsQuery(node)}`));
		let dropped = false;
		// The arrows of the tree go past a node faster than its answer comes; a run
		// that goes on changes the key at each job of the node.
		const wait = setTimeout(() => {
			last = Date.now();
			api
				.get(query)
				.then((answer) => !dropped && (told = { key, answer }))
				.catch(() => !dropped && (told = { key, answer: null }));
		}, readDelay(untrack(() => active), last, Date.now()));
		return () => {
			dropped = true;
			clearTimeout(wait);
		};
	});
	const answer = $derived(told?.answer ?? null);
	const pastRuns = $derived(runRows(answer, node, run));
	const renamed = $derived(renameOf(answer));
	// The agent that started the run that made the node: the run of the page, else the
	// run of the answer. A run of a person has no mark.
	const agent = $derived(isScan ? null : agentOfNode(node, history.runs, answer));
	// The state of a row: the state of its job, else, before the answer, of its run.
	const rowState = (row) => row.state ?? (row.run === run?.run ? runStateOf(run) : null);
	const rowLabel = (row) => row.state ?? (row.run === run?.run ? runStateLabel(run) : '');
	const rowTone = (row) => (row.state ? TONE[row.state] : run?.error ? 'refuse' : TONE[run?.state]);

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

	async function confirmDelete() {
		await deleteNodes([{ path: node.path, id: node.id }], false);
		cascade = null;
		select({ node: null, show: null });
	}

	// A node of the record goes to the centre, as a click in the tree.
	const showNode = (ref) => select({ node: nodeKey(ref), show: 'node' }, { link: true });

	// What the head offers for this node, and the parts of the record that have a row.
	const explore = $derived(!node.ghost && (canExplore(node) || Boolean(table)) && Boolean(explorer_));
	const viewable = $derived(!node.ghost && canView(node, inside));
	const removable = $derived(!node.ghost && Boolean(node.parent));
	const values = $derived(Object.entries(node.fractal?.values || {}));
	const attributes = $derived(Boolean(values.length || node.value || node.hash || node.provenance));
	// The parameters of the job, one row for each name when they are an object.
	const given = $derived(node.provenance?.parameters);
	const parameters = $derived(
		given && typeof given === 'object' && !Array.isArray(given) ? Object.entries(given) : null
	);
	const plain = (value) => value === null || typeof value !== 'object';

	// The parameters then and in the workflow now (boards H and T5). The server says
	// what differs, for the job of the next run that replaces the node: the record
	// holds the parameters with the defaults of the task, and the workflow holds them
	// as written. The reasons of the preview stop at a number of jobs: past it, the
	// page asks for the reason of this node alone, one time for the node as it is and
	// the workflow as it is (a live update reads the preview again, with the same
	// answer). A node that the next run keeps, of a step of the workflow, is made with
	// the parameters of now.
	let asked = $state(remembered); // { key, reason }: the reason of one node, for one workflow
	const known = $derived(flow.preview && !flow.stale && Array.isArray(flow.preview.reasons) ? flow.preview : null);
	const listed = $derived(known ? reasonOf(known.reasons, node) : null);
	const ask = $derived(
		Boolean(known && !listed && known.reasons_more > 0 && fate?.state === 'rerun' && !node.ghost && node.provenance)
	);
	const askKey = $derived(ask ? `${nodeKey(node)}|${node.hash ?? ''}|${JSON.stringify(flow.draft)}` : null);
	$effect(() => {
		const key = askKey;
		if (key === null || untrack(() => asked?.key) === key) return;
		const ref = untrack(() => ({ path: node.path, id: node.id ?? null }));
		const workflow = untrack(() => $state.snapshot(flow.draft));
		api
			.post(path('/preview'), { workflow, reasons_of: ref })
			.then((got) => (asked = remembered = { key, reason: got.reasons_of?.[0] ?? null }))
			.catch(() => (asked = null));
	});
	const reason = $derived(listed ?? (asked && askKey !== null && asked.key === askKey ? asked.reason : null));
	const current = $derived(Boolean(known && maker && !isScan && (!fate || fate.state === 'cleared')));
	const thenNow = $derived(thenAndNow(given, reason, current));
	const showNow = $derived(Boolean(parameters) && thenNow.now);
	// The rows of the table: with no value of now, the ones of the record only.
	const rows = $derived(showNow ? thenNow.rows : thenNow.rows.filter((one) => one.before !== undefined));
	const madeHere = $derived(Boolean(makerName || node.job_mark || node.provenance));
	const preview = $derived(hasPreview(node) && page.name);
	const parentType = $derived(inside?.type ?? null);
</script>

<section class="detail" data-testid="node-detail" data-key={nodeKey(node)}>
	<header class="head">
		<h2 class="name">
			<span class="square" style:background={colour} aria-hidden="true"></span>
			<span class="mono">{node.id ?? node.name}</span>
		</h2>
		{#if node.ghost}
			<StateChip state="new" title={WORDS.notYetTitle}>{WORDS.notYet}</StateChip>
		{:else if node.state === 'no_data'}
			<span class="chip temp" title={WORDS.noDataTitle}>{WORDS.noData}</span>
		{:else}
			<span class="exists" title={NODE_VIEW.existsTitle}>{NODE_VIEW.exists}</span>
		{/if}
		{#if fate && !node.ghost}
			<span class="fate" style={fateColours(fate)} data-testid="node-mark" data-state={fate.state ?? null} title={fate.title}
				>{fateWord(fate)}</span
			>
		{/if}
		<span class="grow"></span>
		<div class="actions">
			{#if explore}
				<a
					class="button"
					href={explorer_}
					target={EXPLORER_WINDOW}
					data-testid="open-explorer"
					data-table={table?.table ?? null}
					title={table ? WORDS.exploreTableTitle : WORDS.exploreTablesTitle}
					onclick={openExplorer}>{table ? NODE_VIEW.exploreTable : NODE_VIEW.exploreTables}</a
				>
			{/if}
			{#if viewable}
				<a
					class="button"
					href={window_}
					target={WINDOW}
					data-testid="open-vizarr"
					title={node.type === 'table' ? NODE_VIEW.viewerTableTitle : NODE_VIEW.viewerTitle}
					onclick={openWindow}>{NODE_VIEW.viewer}</a
				>
				{#if VIEWABLE.includes(node.type)}
					<button disabled={page.working === 'view'} title={NODE_VIEW.napariTitle} onclick={openViewer}
						>{NODE_VIEW.napari}</button
					>
				{/if}
			{/if}
			{#if removable && !cascade}
				<button class="quiet remove" disabled={Boolean(page.busy)} onclick={askDelete}>{WORDS.delete}</button>
			{/if}
		</div>
	</header>

	{#if opened}
		<div class="muted small" data-testid="viewer-opened">{NODE_VIEW.napariOpened}</div>
	{/if}
	{#if removable && cascade}
		<div class="confirm">
			<div>
				The delete removes {cascade.length} nodes: this node, each node inside it, each node that a job created
				from it, and the other nodes of their jobs.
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
		<div class="note" data-testid="node-coming">{NODE_VIEW.coming(node.ready)}</div>
	{/if}

	<section class="facts" aria-label={NODE_VIEW.facts}>
		<div class="fact wide">
			<span class="label">{NODE_VIEW.path}</span>
			<span class="value path-line">
				<span class="mono path" data-testid="node-path" data-absolute={absolute}
					>{#if root}<span class="root">{root}</span>{/if}{root ? absolute.slice(root.length) : node.path}{node.id ? ` · ${node.id}` : ''}</span
				>
				<button class="quiet copy" title={NODE_VIEW.copyPathTitle} onclick={copyPath} data-testid="node-path-copy"
					>{copied ? NODE_VIEW.copied : NODE_VIEW.copyPath}</button
				>
			</span>
		</div>
		<div class="fact">
			<span class="label">{NODE_VIEW.kind}</span>
			<span class="value">{NODE_VIEW.kindOf(node.type, parentType)}</span>
		</div>
		<div class="fact">
			<span class="label">{NODE_VIEW.madeBy}</span>
			<span class="value">
				{#if makerName}
					<span class="maker"><span class="square small-square" style:background={colour} aria-hidden="true"></span><strong
							>{makerName}</strong
						></span
					>
				{:else}
					<span class="muted">{NODE_VIEW.nobody}</span>
				{/if}
			</span>
		</div>
	</section>

	<div class="columns">
		{#if preview || attributes || takers.length}
			<div class="column main">
				{#if preview}
					{#key nodeKey(node)}
						<Preview {node} parent={inside} dataset={page.name} />
					{/key}
				{/if}
				{#if takers.length}
					<section class="box">
						<div class="box-head"><h3>{WORDS.takenBy}</h3></div>
						<div class="box-body links" data-testid="node-takers">
							{#each takers as one}
								<div>
									<LinkButton onclick={() => select({ step: one.step }, { link: true })}>{one.step}</LinkButton>
									<span class="muted">as {one.argument}</span>
								</div>
							{/each}
						</div>
					</section>
				{/if}
				{#if attributes}
					<section class="box">
						<div class="box-head"><h3>{WORDS.attributes}</h3></div>
						<dl class="box-body record">
							{#if node.provenance}
								<dt>{WORDS.task}</dt>
								<dd>{node.provenance.task.package} · {node.provenance.task.name} {node.provenance.task.version}</dd>
							{/if}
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
					</section>
				{/if}
			</div>
		{/if}

		<div class="column side">
			{#if madeHere}
				<section class="box" data-testid="node-made">
					<div class="box-head"><h3>{NODE_VIEW.madeBy}</h3></div>
					<div class="box-body">
						{#if makerName}
							<div class="line">
								<span class="maker"><span class="square small-square" style:background={colour} aria-hidden="true"
									></span><strong>{makerName}</strong></span
								>
								<span class="grow"></span>
								{#if makerId}
									<LinkButton data-testid="node-step" data-step={makerId} onclick={() => select({ step: makerId }, { link: true })}
										>{isScan ? NODE_VIEW.openScan : NODE_VIEW.openStep}</LinkButton
									>
								{/if}
							</div>
						{/if}
						{#if node.job_mark}
							<div class="line">
								{#if run}
									<span class="muted">{NODE_VIEW.run} {run.number} · {when(run.ended ?? run.started)}</span>
									<span class="grow"></span>
									<LinkButton
										data-testid="node-run"
										title={NODE_VIEW.logTitle}
										onclick={() => openRun(run.run, { job: node.job_mark.job, link: true })}>{NODE_VIEW.log}</LinkButton
									>
								{:else if isScan}
									<span class="muted mono" title="probe {node.job_mark.run}">{WORDS.probe} · {node.job_mark.run.slice(0, 8)}…</span>
								{:else}
									<span class="muted mono" title="run {node.job_mark.run}, job {node.job_mark.job}"
										>{WORDS.run} {node.job_mark.run.slice(0, 8)}…</span
									>
								{/if}
							</div>
						{/if}
						<!-- Who started the run that made the node, when an agent did: a line of its own. -->
						{#if agent}
							<div class="muted started-by" data-testid="node-started-by">
								{NODE_AUTHOR.startedBy}
								<AgentMark name={agent} title={NODE_AUTHOR.madeTitle(agent)} data-testid="node-agent" />
							</div>
						{/if}
						{#if rows.length || (showNow && thenNow.task)}
							<table class="facts-table" data-testid="node-parameters" data-now={showNow ? 'true' : null}>
								<thead>
									<tr
										><th>{NODE_VIEW.parameter}</th><th class="num">{run ? `${NODE_VIEW.run} ${run.number}` : WORDS.parameters}</th
										>{#if showNow}<th class="num" title={REASONS.nowTitle}>{REASONS.now}</th>{/if}</tr
									>
								</thead>
								<tbody>
									{#if showNow && thenNow.task}
										<tr class="changed" data-testid="node-task" data-changed="true">
											<td>{WORDS.task}<span class="unseen">{` ${REASONS.changedRow}`}</span></td>
											<td class="num mono">{thenNow.task.before}</td>
											<td class="num mono now">{thenNow.task.now}</td>
										</tr>
									{/if}
									{#each rows as one (one.name)}
										<tr
											class:changed={showNow && one.changed}
											data-testid="node-parameter"
											data-name={one.name}
											data-changed={showNow ? String(one.changed) : null}
										>
											<td class="mono"
												>{one.name}{#if showNow && one.changed}<span class="unseen">{` ${REASONS.changedRow}`}</span>{/if}</td
											>
											{#each showNow ? [one.before, one.after] : [one.before] as value, side}
												<td class="num" class:now={side === 1}>
													{#if value === undefined}
														<span class="muted">{REASONS.none}</span>
													{:else if plain(value)}
														<span class="mono">{JSON.stringify(value)}</span>
													{:else}
														<pre>{JSON.stringify(value, null, 1)}</pre>
													{/if}
												</td>
											{/each}
										</tr>
									{/each}
								</tbody>
							</table>
						{:else if node.provenance && given !== undefined && !parameters}
							<pre>{JSON.stringify(given, null, 1)}</pre>
						{/if}
						{#if from.length}
							<table class="facts-table" data-testid="node-from">
								<thead>
									<tr><th>{NODE_VIEW.input}</th><th class="num">{NODE_VIEW.nextRun}</th></tr>
								</thead>
								<tbody>
									{#each from.slice(0, 8) as one}
										{@const mark = marks.get(nodeKey(one))}
										<tr class:again={mark?.state === 'rerun'}>
											<td>
												<div class="muted small">{one.name}</div>
												{#if has(nodeKey(one))}
													<LinkButton class="mono" onclick={() => showNode(one)}>{where(one)}</LinkButton>
												{:else}
													<span class="mono">{where(one)}</span>
												{/if}
											</td>
											<td class="num nowrap">
												{#if mark}
													<span class="fate" style={fateColours(mark)} title={mark.title}>{fateWord(mark)}</span>
												{:else if has(nodeKey(one))}
													<StateChip state="exists" quiet>{NODE_VIEW.exists}</StateChip>
												{/if}
											</td>
										</tr>
									{/each}
								</tbody>
							</table>
							{#if from.length > 8}<div class="muted">… and {from.length - 8} more</div>{/if}
						{/if}
					</div>
				</section>
			{/if}

			{#if fate || pastRuns.length}
				<section class="box" data-testid="node-runs">
					<div class="box-head"><h3>{NODE_VIEW.runs}</h3></div>
					<table class="runs">
						<thead>
							<tr><th>{NODE_VIEW.run}</th><th>{NODE_VIEW.when}</th><th class="num">{NODE_VIEW.state}</th></tr>
						</thead>
						<tbody>
							{#if fate}
								<tr class="next" data-testid="node-next-run" data-state={fate.state ?? null}>
									<td><strong>{NODE_VIEW.nextRun}</strong></td>
									<td class="muted">{NODE_VIEW.notStarted}</td>
									<td class="num"><span class="fate" style={fateColours(fate)} title={fate.title}>{fateWord(fate)}</span></td>
								</tr>
							{/if}
							{#each pastRuns as one (one.run)}
								<tr
									data-testid="node-run-row"
									data-run={one.run}
									data-number={one.number}
									data-made={one.made ? 'true' : null}
									data-state={rowState(one)}
								>
									<td
										><LinkButton title={one.made ? NODE_RUNS.madeTitle : NODE_RUNS.runTitle} onclick={() => openRun(one.run, { link: true })}
											>{NODE_VIEW.run} {one.number}</LinkButton
										></td
									>
									<td>{when(one.at)}</td>
									<td class="num"
										><span class="state {rowTone(one)}" title={one.state ? NODE_RUNS.stateTitle : null}
											>{#if one.state === 'done'}<span aria-hidden="true">{`${NODE_RUNS.done} `}</span>{/if}{rowLabel(one)}</span
										></td
									>
								</tr>
							{/each}
						</tbody>
					</table>
					{#if renamed}
						<div class="renamed" data-testid="node-runs-renamed" data-gone={renamed.gone} data-others={renamed.others.length || null}>
							{#if renamed.gone}
								<span title={NODE_RUNS.goneTitle}>{NODE_RUNS.gone(renamed.gone)}</span>
							{/if}
							{#each renamed.others as group (group.step)}
								<span class="before" title={NODE_RUNS.beforeTitle}
									>{`${NODE_RUNS.before(group.step)} `}{#each group.runs as one, at (one.run)}{#if at}<span aria-hidden="true"
												>{NODE_RUNS.between}</span
											>{/if}<LinkButton
											data-testid="node-runs-before"
											data-run={one.run}
											onclick={() => openRun(one.run, { link: true })}>{NODE_VIEW.run} {one.number}</LinkButton
										>{/each}</span
								>
							{/each}
						</div>
					{/if}
				</section>
			{/if}
		</div>
	</div>
</section>

<style>
	/* The record, as the other views of the centre: a head, a strip of facts, and
	   boxes in two columns that go one under the other in a narrow centre. */
	.detail {
		display: flex;
		flex-direction: column;
		gap: 14px;
		min-width: 0;
	}
	.head {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 8px 12px;
		min-height: 30px;
	}
	.name {
		display: inline-flex;
		align-items: center;
		gap: 10px;
		min-width: 0;
		font-size: 21px;
		font-weight: var(--weight-title);
		letter-spacing: -0.01em;
		line-height: 1.1;
		overflow-wrap: anywhere;
	}
	.name .mono {
		font-family: var(--mono);
		font-size: inherit;
	}
	.square {
		flex: none;
		width: 14px;
		height: 14px;
		border-radius: 2px;
	}
	.small-square {
		width: 9px;
		height: 9px;
	}
	.exists {
		color: var(--ok);
		font-weight: var(--weight-bold);
		white-space: nowrap;
	}
	/* What the next run does: its word, dark, on the pale of its state with its line
	   (`stateColours`): "made again" is the pale petrol of what runs next. */
	.fate {
		padding: 1px 7px;
		border-radius: 4px;
		border: 1px solid var(--strong, var(--edge));
		background: var(--soft, var(--band));
		font-weight: var(--weight-bold);
		white-space: nowrap;
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px 8px;
	}
	.actions a,
	.actions button {
		height: 28px;
		display: inline-flex;
		align-items: center;
		padding: 0 11px;
	}
	.actions .remove {
		padding: 0 6px;
		color: var(--refuse);
	}
	.remove:hover:not(:disabled) {
		color: var(--refuse);
		border-color: var(--refuse);
		background: var(--refuse-soft);
	}
	.note {
		border-left: 3px solid var(--accent);
		border-radius: 0 6px 6px 0;
		background: var(--accent-soft);
		padding: 5px 10px;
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
	/* The strip of facts: a label in small capitals over a value, as in the workflow
	   view. The line between two is the strip under them, through a gap. */
	.facts {
		display: flex;
		flex-wrap: wrap;
		gap: 1px;
		overflow: hidden;
		border: 1px solid var(--line);
		border-radius: var(--radius);
		background: var(--line);
	}
	.fact {
		flex: 1 1 150px;
		display: flex;
		flex-direction: column;
		gap: 3px;
		padding: 10px 14px;
		background: var(--card);
		min-width: 0;
	}
	.fact.wide {
		flex: 2.6 1 330px;
	}
	.label {
		font-size: var(--text-xs);
		font-weight: var(--weight-bold);
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: var(--muted);
	}
	.path {
		font-size: var(--text-sm);
		overflow-wrap: anywhere;
	}
	.path-line {
		display: flex;
		align-items: baseline;
		gap: 8px;
	}
	.path .root {
		color: var(--muted);
	}
	.copy {
		flex: none;
		margin-left: auto;
		font-size: var(--text-xs);
	}
	.maker {
		display: inline-flex;
		align-items: center;
		gap: 7px;
	}
	.maker strong {
		font-weight: var(--weight-bold);
	}
	/* The preview at the left, what made the node and its runs at the right. */
	.columns {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-start;
		gap: 14px;
	}
	.column {
		display: flex;
		flex-direction: column;
		gap: 14px;
		min-width: 0;
	}
	.column.main {
		flex: 3 1 400px;
	}
	.column.side {
		flex: 2 1 300px;
	}
	.box {
		border: 1px solid var(--line);
		border-radius: var(--radius);
		background: var(--card);
		min-width: 0;
	}
	.box-head {
		display: flex;
		align-items: center;
		height: 36px;
		padding: 0 14px;
		border-bottom: 1px solid var(--line);
	}
	.box-head h3 {
		font-size: var(--text-md);
		font-weight: var(--weight-title);
	}
	.box-body {
		display: flex;
		flex-direction: column;
		gap: 8px;
		padding: 12px 14px;
		min-width: 0;
	}
	.line {
		display: flex;
		align-items: baseline;
		gap: 10px;
		min-width: 0;
	}
	.links {
		gap: 3px;
	}
	/* Who started the run that made the node: a line of its own, under the run, close
	   to it. A long name of an agent is cut, whole in the title of the mark. */
	.started-by {
		display: flex;
		align-items: baseline;
		gap: 5px;
		min-width: 0;
		margin-top: -4px;
		white-space: nowrap;
	}
	.started-by :global(.agent-mark) {
		display: block;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.started-by :global(.agent-mark .diamond) {
		display: inline-block;
		margin: 0 6px 1px 1px;
	}
	/* The tables of the boxes: the head in small capitals, as T5 and T6 write it. */
	table th {
		font-size: var(--text-xs);
		font-weight: var(--weight-bold);
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: var(--muted);
	}
	.facts-table th,
	.facts-table td {
		padding: 6px 0;
	}
	.facts-table th + th,
	.facts-table td + td {
		padding-left: 10px;
	}
	.facts-table td {
		overflow-wrap: anywhere;
	}
	/* An input that the next run makes again: the pale petrol of what runs next. A
	   parameter that changed since the node was made: the pale petrol of a value that
	   changed, with its value of now bold, as T5 draws it. */
	tr.again td,
	tr.changed td {
		background: var(--accent-soft);
	}
	tr.changed td.now {
		font-weight: var(--weight-bold);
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
	/* The pale of the row goes a little past its words, which stay in line with the
	   other rows. */
	tr.changed td:first-child {
		box-shadow: -6px 0 0 var(--accent-soft);
	}
	tr.changed td:last-child {
		box-shadow: 6px 0 0 var(--accent-soft);
	}
	.runs th,
	.runs td {
		padding: 7px 14px;
	}
	.runs td:first-child,
	.runs td:last-child {
		white-space: nowrap;
	}
	.runs th + th,
	.runs td + td {
		padding-left: 0;
	}
	.runs tr.next td {
		background: var(--accent-soft);
	}
	/* A rename, in a line under the runs. */
	.renamed {
		display: flex;
		flex-direction: column;
		gap: 3px;
		padding: 8px 14px 10px;
		border-top: 1px solid var(--line);
		font-size: var(--text-sm);
		color: var(--muted);
	}
	.state {
		font-weight: var(--weight-bold);
	}
	.state.ok {
		color: var(--ok);
	}
	.state.warn {
		color: var(--warn);
	}
	.state.refuse {
		color: var(--refuse);
	}
	.nowrap {
		white-space: nowrap;
	}
	dl.record {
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
</style>
