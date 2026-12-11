<script>
	// One step of the workflow, in one scroll: where each node argument takes its
	// node, its parameters, what it creates, and what the task package says about
	// it. The counts beside each part come from the engine, on the draft.
	import { taskOf } from '../stores/catalog.svelte.js';
	import { data } from '../stores/data.svelte.js';
	import { look } from '../stores/lens.svelte.js';
	import { nodeKey } from '../stores/query.js';
	import { select } from '../stores/selection.svelte.js';
	import { flow, stepState, stepCounts, edited } from '../stores/workflow.svelte.js';
	import { refusesMove } from '../workflow/refs.js';
	import RenameId from '../RenameId.svelte';
	import Entries from '../Entries.svelte';
	import Where from '../Where.svelte';
	import Glyph from '../Glyph.svelte';
	import ParameterForm from '../ParameterForm.svelte';
	import TaskDoc from '../tasks/TaskDoc.svelte';
	import { address } from '../tasks/packages.js';
	import Section from './Section.svelte';
	import { STATES, countsOf, TEMPORARY } from '../words.js';

	let { step, index } = $props();

	// The counts of the head, in the order that they had: to run, exist, queued.
	const HEAD_COUNTS = countsOf('jobs', 'exist', 'waiting', 'blocked', 'refused');
	const task = $derived(taskOf(step.task));
	const state = $derived(stepState(step.id));
	const counts = $derived(stepCounts(step.id));
	const notMade = $derived(
		['blocked', 'refused'].flatMap((kind) =>
			(flow.preview?.preview?.[kind] || [])
				.filter((one) => one.step === step.id)
				.map((one) => ({ kind, ...one }))
		)
	);
	const reasons = $derived.by(() => {
		const byText = new Map();
		for (const one of notMade) {
			const key = `${one.kind}: ${one.text}`;
			byText.set(key, { ...one, count: (byText.get(key)?.count || 0) + 1 });
		}
		return [...byText.values()];
	});

	const RELATIONS = ['derived_from', 'descendant_of', 'ancestor_of', 'sibling_of'];
	const modeOf = (name) => {
		const selection = step.secondary?.[name];
		return !selection ? 'default' : selection.related ? 'related' : 'from';
	};
	const defaultText = (argument) => {
		const rule = argument.default;
		if (!rule) return argument.optional ? 'no node' : 'no default: bind a node';
		if (rule.same_as) return `the same node as ${rule.same_as}`;
		if (rule.parent_of) return `the parent of ${rule.parent_of}`;
		return `the nearest ${rule.role} above ${rule.ancestor_of}`;
	};

	function setMode(name, wanted) {
		step.secondary ??= {};
		if (wanted === 'default') delete step.secondary[name];
		else if (wanted === 'from') step.secondary[name] = { from: [] };
		else step.secondary[name] = { related: [{ type: 'derived_from', from: [] }] };
		edited();
	}

	// A step comes after each step that it names: a move that breaks it is refused.
	const refused = (by) => refusesMove($state.snapshot(flow.draft), index, by);

	function move(by) {
		const steps = flow.draft.steps;
		const [one] = steps.splice(index, 1);
		steps.splice(index + by, 0, one);
		edited();
	}

	function remove() {
		flow.draft.steps.splice(index, 1);
		edited();
		select({ step: null }, { replace: true });
	}

	// The nodes that a node argument selects, marked in the tree of the dataset.
	const highlight = (argument) => look('in', argument);
	const selected = (argument) => flow.preview?.selected?.[step.id]?.[argument]?.length ?? 0;

	// The nodes of each output: the ones that exist, and the ones of the next run.
	const made = $derived.by(() => {
		const count = {};
		for (const node of data.nodes) {
			if (node.owner === step.id && node.output) count[node.output] = (count[node.output] || 0) + 1;
		}
		return count;
	});
	const coming = $derived.by(() => {
		const have = new Set(data.nodes.map(nodeKey));
		const count = {};
		for (const one of flow.preview?.new || []) {
			if (one.step === step.id && !have.has(nodeKey(one))) count[one.output] = (count[one.output] || 0) + 1;
		}
		return count;
	});

	const values = $derived(Object.keys(step.parameters || {}).length);
	const outputs = $derived(Object.entries(task?.outputs || {}));
</script>

<section class="step" class:temporary={step.temporary} data-testid="step-editor">
	<header class="row">
		<span class="number">{index + 1}</span>
		<h3>{step.name || step.id}</h3>
		<span class="chip mono">{step.task.name}</span>
		{#if step.temporary}<span class="chip temp" data-testid="intermediate" title={TEMPORARY.title}>{TEMPORARY.label}</span>{/if}
		<span class="grow"></span>
		{#if !task}
			<span class="chip refuse">no such task</span>
		{:else if state}
			{#each HEAD_COUNTS as one (one.key)}
				{#if state[one.key]}<span class="chip {STATES[one.state].tone}" data-state={one.state} data-count={state[one.key]} title={one.title}
						>{state[one.key]} {one.word}</span
					>{/if}
			{/each}
			{#if state.closed}<span class="chip {STATES.current.tone}" data-state="current" title={STATES.current.title}>{STATES.current.label}</span>{/if}
		{/if}
	</header>

	<div class="row meta">
		<label class="row">name <input bind:value={step.name} oninput={edited} /></label>
		<RenameId kind="step" id={step.id} onrenamed={(id) => select({ step: id }, { replace: true })} />
		<span class="grow"></span>
		<button class="quiet" disabled={Boolean(refused(-1))} onclick={() => move(-1)} title={refused(-1) || 'move up'}
			>↑</button
		>
		<button class="quiet" disabled={Boolean(refused(1))} onclick={() => move(1)} title={refused(1) || 'move down'}
			>↓</button
		>
		<button class="quiet danger" onclick={remove}>remove</button>
	</div>

	{#if task}
		<Section name="inputs" title="inputs" summary={counts ? `${counts.primary} candidates` : ''}>
			<div class="inputs">
				<div class="keyword" data-argument={task.primary.name} data-of={step.id}>
					<b>{task.primary.name}</b>
					<span class="muted small">primary · {task.primary.accepts.type}</span>
				</div>
				<div class="control">
					<Entries entries={step.primary.from} before={index} />
					<Where holder={step.primary} />
				</div>
				<div class="count">
					<button
						class="chip"
						data-testid="primary-count"
						data-count={counts?.primary ?? null}
						onclick={() => highlight(task.primary.name)}
						title="show in the dataset">{counts?.primary ?? '…'} candidates</button
					>
				</div>

				{#each Object.entries(task.secondary || {}) as [name, argument]}
					{@const mode = modeOf(name)}
					{@const relationCounts = counts?.secondary?.[name] || []}
					<div class="keyword" data-argument={name} data-of={step.id}>
						<b>{name}</b>
						<span class="muted small"
							>{argument.accepts.type}{argument.many ? ' · many' : ''}{argument.optional
								? ' · optional'
								: ''}</span
						>
					</div>
					<div class="control">
						<div class="row">
							<select value={mode} onchange={(event) => setMode(name, event.target.value)}>
								<option value="default">default</option>
								<option value="related">related to</option>
								<option value="from">from</option>
							</select>
							{#if mode === 'default'}
								<span class="muted">{defaultText(argument)}</span>
							{:else if mode === 'from'}
								<Entries entries={step.secondary[name].from} before={index} />
							{:else}
								<select
									value={step.secondary[name].anchor ?? ''}
									onchange={(event) => {
										if (event.target.value) step.secondary[name].anchor = event.target.value;
										else delete step.secondary[name].anchor;
										edited();
									}}
									title="the node that the first relation starts from"
								>
									<option value="">{task.primary.name}</option>
									{#each Object.keys(task.secondary).filter((other) => other !== name) as other}
										<option>{other}</option>
									{/each}
								</select>
							{/if}
						</div>
						{#if mode === 'from'}
							<Where holder={step.secondary[name]} />
						{:else if mode === 'related'}
							{#each step.secondary[name].related as relation, at}
								<div class="relation">
									<div class="row">
										<select bind:value={relation.type} onchange={edited}>
											{#each RELATIONS as type}<option value={type}>{type.replace('_', ' ')}</option>{/each}
										</select>
										<Entries entries={relation.from} before={index} />
										<span class="grow"></span>
										<Glyph counts={relationCounts[at]} many={argument.many} optional={argument.optional} />
										{#if step.secondary[name].related.length > 1}
											<button
												class="quiet"
												onclick={() => {
													step.secondary[name].related.splice(at, 1);
													edited();
												}}>×</button
											>
										{/if}
									</div>
									<Where holder={relation} />
								</div>
							{/each}
							<button
								class="quiet small"
								onclick={() => {
									step.secondary[name].related.push({ type: 'descendant_of', from: [] });
									edited();
								}}>+ relation</button
							>
						{/if}
					</div>
					<div class="count">
						{#if mode !== 'related'}
							<Glyph counts={relationCounts[0]} many={argument.many} optional={argument.optional} />
						{/if}
						<button class="chip" onclick={() => highlight(name)} title="show in the dataset"
							>{selected(name)} nodes</button
						>
					</div>
				{/each}
			</div>
			{#if counts && !counts.final}
				<div class="muted small" data-testid="counts-pending">The counts are not final: a step that a selection names is not closed.</div>
			{/if}
			{#each reasons.slice(0, 4) as reason}
				<div class="notice {reason.kind === 'blocked' ? 'warn' : ''} small" data-testid="not-made">
					{reason.kind} ×{reason.count}: {reason.text}
					<button
						class="link mono"
						title="show the node in the dataset"
						onclick={() => select({ node: nodeKey(reason.primary) }, { link: true })}
						>{reason.primary.path}{reason.primary.id ? ` · ${reason.primary.id}` : ''}</button
					>{reason.count > 1 ? ', …' : ''}
				</div>
			{/each}
		</Section>

		<Section name="parameters" title="parameters" summary={values ? `${values} given` : 'the defaults'}>
			<ParameterForm
				schema={task.parameters}
				values={step.parameters}
				readable={flow.preview?.readable?.[step.id] || []}
			/>
		</Section>

		<Section name="outputs" title="outputs" summary={outputs.map(([name]) => name).join(' · ')}>
			{#if outputs.length === 0 && !task.other_outputs}
				<span class="muted small">The task creates no node.</span>
			{/if}
			<div class="outputs">
				{#each outputs as [name, output]}
					<div class="keyword">
						<b>{name}</b>
						<span class="muted small">{output.type}{output.promise === 'maybe' ? ' · maybe' : ''}</span>
					</div>
					<div class="muted small place">
						{#if output.promise === 'exact'}
							one for a job{#if output.path}, at <span class="mono">{output.path}</span>{:else}: a value{/if}
						{:else}
							the task says which nodes when it runs
						{/if}
					</div>
					<div class="count">
						<button class="chip" onclick={() => look('out')} title="show in the dataset"
							>{made[name] || 0} nodes{#if coming[name]}<span class="more"> · {coming[name]} more in the next run</span
								>{/if}</button
						>
					</div>
				{/each}
			</div>
			{#if task.other_outputs}
				<div class="muted small">The task can create nodes that its manifest does not name.</div>
			{/if}
			<label class="row" title="The run removes the data of the nodes of a temporary step when no later job needs it"
				><input
					type="checkbox"
					checked={step.temporary || false}
					onchange={(event) => {
						if (event.target.checked) step.temporary = true;
						else delete step.temporary;
						edited();
					}}
				/>{TEMPORARY.label}
				<span class="muted small">a run removes the data of these nodes when no later job needs it</span></label
			>
		</Section>

		<Section name="docs" title="docs" summary="{step.task.package} {step.task.version}" folded>
			<TaskDoc {task} reference={step.task} link />
		</Section>
	{:else}
		<div class="notice">
			No registered manifest has the task {step.task.package}
			{step.task.name}
			{step.task.version}. Register its package in
			<a href={address(step.task.package, step.task.version)}>Tasks</a>.
		</div>
	{/if}
</section>

<style>
	.step {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	.step.temporary header {
		border-left: 3px solid var(--temp);
		padding-left: 8px;
	}
	.number {
		flex: none;
		width: 20px;
		height: 20px;
		border-radius: 50%;
		background: var(--accent);
		color: #fff;
		font-size: 11px;
		display: flex;
		align-items: center;
		justify-content: center;
	}
	.meta {
		gap: 12px;
	}
	.inputs,
	.outputs {
		display: grid;
		grid-template-columns: 130px 1fr max-content;
		gap: 8px 12px;
		align-items: start;
	}
	.outputs {
		align-items: center;
	}
	.keyword {
		display: flex;
		flex-direction: column;
	}
	.control {
		display: flex;
		flex-direction: column;
		gap: 4px;
		min-width: 0;
	}
	.place {
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.count {
		display: flex;
		flex-direction: column;
		align-items: flex-end;
		gap: 4px;
	}
	.count button.chip {
		cursor: pointer;
	}
	.more {
		color: var(--accent);
	}
	.relation {
		border-left: 2px solid var(--line);
		padding-left: 8px;
		display: flex;
		flex-direction: column;
		gap: 3px;
	}
	.link {
		border: none;
		background: none;
		padding: 0;
		color: inherit;
		text-decoration: underline;
		cursor: pointer;
	}
</style>
