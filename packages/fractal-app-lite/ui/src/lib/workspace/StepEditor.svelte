<script>
	// One step of the workflow, in one scroll: where each node argument takes its
	// node, its parameters, what it creates, and what the task package says about
	// it. The counts beside each part come from the engine, on the draft.
	//
	// The step says its runs (step 8 of the plan of the centre pane, boards M, Q, T2
	// and T3): a strip of facts under the title, beside a parameter the value of the
	// last run of the step where the draft differs ("Run 13 used 1200"), or of the run
	// that goes on ("Run 14 · uses 1000"), a time beside the count of jobs, and an
	// example output, folded by default. The descriptions are tooltips.
	//
	// A step that an agent changed says so under its facts (step A2, boards S and T10):
	// what changed, "See the changes", "Take it back" and "Seen". An output that a run
	// of an agent made has the mark of the agent and the run.
	import { setContext } from 'svelte';
	import { lastRun } from '../run/lastRun.svelte.js';
	import { timeOf, roughly } from '../run/times.js';
	import { history } from '../stores/runs.svelte.js';
	import { taskOf } from '../stores/catalog.svelte.js';
	import { data } from '../stores/data.svelte.js';
	import { look } from '../stores/lens.svelte.js';
	import { nodeKey } from '../stores/query.js';
	import { flow, stepState, stepCounts, edited, agentWrites, agentMark, takeBackStep, seenStep } from '../stores/workflow.svelte.js';
	import { runOfOutput } from '../stores/agentChanges.js';
	import { select, openRun } from '../stores/selection.svelte.js';
	import AgentMark from '../agent/AgentMark.svelte';
	import LinkButton from '../run/LinkButton.svelte';
	import AgentChanged from './AgentChanged.svelte';
	import { refusesMove } from '../workflow/refs.js';
	import RenameId from '../RenameId.svelte';
	import ColourPick from './ColourPick.svelte';
	import Entries from '../Entries.svelte';
	import Where from '../Where.svelte';
	import Glyph from '../Glyph.svelte';
	import ParameterForm from '../ParameterForm.svelte';
	import TaskDoc from '../tasks/TaskDoc.svelte';
	import { address } from '../tasks/packages.js';
	import Section from './Section.svelte';
	import StepFacts from './StepFacts.svelte';
	import ExampleOutput from './ExampleOutput.svelte';
	import About from '../params/About.svelte';
	import { RUN_NOTES } from '../params/notes.js';
	import { NodeIcon, stepColour } from '../ui/index.js';
	import { STATES, countsOf, TEMPORARY, RELATIONS, BINDING_MODES, INTERMEDIATE_TOGGLE, BINDING, ACTIONS, STEP, STEP_RUNS, AGENT_CHANGED } from '../words.js';
	import { autoText, noDefaultText, noun, plural, examplePair, firstCandidate, refText } from './bindings.js';
	import { lastRunOf, activeRun, parametersIn, notes } from './stepRuns.js';
	import { runForStep } from './runCopy.js';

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

	const RELATION_TYPES = Object.keys(RELATIONS);
	const modeOf = (name) => {
		const selection = step.secondary?.[name];
		return !selection ? 'default' : selection.related ? 'related' : 'from';
	};
	// The arguments whose way to take a node the user opened with "Override".
	let overridden = $state({});
	const showsMode = (name, argument) => modeOf(name) !== 'default' || overridden[name] || !argument.default;

	function setMode(name, wanted) {
		step.secondary ??= {};
		if (wanted === 'default') delete step.secondary[name];
		else if (wanted === 'from') step.secondary[name] = { from: [] };
		else step.secondary[name] = { related: [{ type: 'derived_from', from: [] }] };
		overridden[name] = wanted !== 'default';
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

	// The nodes of the next run, by output: new ones, and the ones that it creates
	// again in place of a node that is there.
	const coming = $derived.by(() => {
		const have = new Set(data.nodes.map(nodeKey));
		const count = {};
		for (const one of flow.preview?.new || []) {
			if (one.step === step.id && !have.has(nodeKey(one))) count[one.output] = (count[one.output] || 0) + 1;
		}
		return count;
	});
	const again = $derived.by(() => {
		const have = new Set(data.nodes.map(nodeKey));
		const count = {};
		for (const one of flow.preview?.new || []) {
			if (one.step === step.id && have.has(nodeKey(one))) count[one.output] = (count[one.output] || 0) + 1;
		}
		return count;
	});

	// One real pair of inputs of a job, or the first input of the next run.
	const example = $derived.by(() => {
		if (!task) return null;
		const selected = flow.preview?.selected?.[step.id];
		const pair = examplePair(data.nodes, step.id, selected, task.primary.name);
		if (pair) return { ...pair, ran: true };
		const first = firstCandidate(selected, task.primary.name);
		return first ? { primary: first, secondary: [], ran: false } : null;
	});
	const per = $derived(task ? noun(task.primary) : 'input');
	// The first paragraph of what the task does, for the tooltip of its card.
	const about = $derived((task?.description || '').split(/\n\s*\n/)[0].replace(/\s+/g, ' ').replace(/`+/g, '').trim());
	// The time of the jobs of the step, from the times of its jobs in the last run.
	const primarySeconds = $derived(counts?.primary ? timeOf({ [step.id]: counts.primary }, lastRun.times) : null);

	// The last run of the step and the run that goes on, with the values of the step
	// in their copies of the workflow: the page reads each copy once.
	const last = $derived(lastRunOf(history.runs, step.id));
	const active = $derived(activeRun(history.runs));
	// A read that fails is asked again a few seconds later, a few times.
	let copies = $state({}); // the parameters of the step by the id of a run; null for a run with no such step
	let retry = $state(0); // a change asks the effect again
	const failed = {}; // the failed reads of each run
	const reading = new Set(); // the runs whose copy is on its way
	$effect(() => {
		void retry;
		for (const run of [last?.run, active?.run]) {
			if (!run || run in copies || reading.has(run)) continue;
			reading.add(run);
			runForStep(run, step.id).then(
				(record) => {
					reading.delete(run);
					copies = { ...copies, [run]: parametersIn(record.workflow, step.id) };
				},
				() => {
					reading.delete(run);
					failed[run] = (failed[run] || 0) + 1;
					if (failed[run] <= 3) setTimeout(() => retry++, 3000);
				}
			);
		}
	});
	const names = $derived(Object.keys(task?.parameters?.properties || {}));
	const runNotes = $derived(
		notes(
			step.parameters,
			names,
			last && copies[last.run] !== undefined ? { number: last.number, parameters: copies[last.run] } : null,
			active ? { number: active.number, parameters: copies[active.run] ?? null } : null
		)
	);
	setContext(RUN_NOTES, (name) => runNotes[name] ?? null);

	// The nodes of each output that are there: the ones of the step, and the ones
	// that the next run creates again. After a change of a parameter the engine no
	// longer names the step as their owner, but they are there until the run.
	const there = $derived.by(() => {
		const keys = {};
		const add = (output, key) => (keys[output] ??= new Set()).add(key);
		for (const node of data.nodes) if (node.owner === step.id && node.output) add(node.output, nodeKey(node));
		const have = new Set(data.nodes.map(nodeKey));
		for (const one of flow.preview?.new || []) {
			if (one.step === step.id && have.has(nodeKey(one))) add(one.output, nodeKey(one));
		}
		return Object.fromEntries(Object.entries(keys).map(([output, set]) => [output, set.size]));
	});

	const values = $derived(Object.keys(step.parameters || {}).length);
	const outputs = $derived(Object.entries(task?.outputs || {}));

	// What an agent changed in the step, until the person says "Seen". When its notice
	// goes, the title of the step takes the focus.
	const mark = $derived(agentMark(step.id));
	let title = $state(null);
	// The run that made the nodes of each output that are there (as `there` counts
	// them), when an agent started it.
	const agentRuns = $derived.by(() => {
		const remade = new Set((flow.preview?.new || []).filter((one) => one.step === step.id).map((one) => `${one.output}|${nodeKey(one)}`));
		const runs = {};
		for (const [name] of outputs) {
			const nodes = data.nodes.filter((node) => (node.owner === step.id && node.output === name) || remade.has(`${name}|${nodeKey(node)}`));
			const run = runOfOutput(nodes, history.runs);
			if (run?.author?.kind === 'agent') runs[name] = run;
		}
		return runs;
	});
</script>

<section class="step" class:temporary={step.temporary} data-testid="step-editor" style:--step={stepColour(index, step.id)}>
	<header class="row head">
		<span class="number" aria-hidden="true">{index + 1}</span>
		<h3 class="text-title" tabindex="-1" bind:this={title}>{step.name || step.id}</h3>
		{#if step.temporary}<span class="chip temp" data-testid="intermediate" title={TEMPORARY.title}>{TEMPORARY.label}</span>{/if}
		<span class="grow"></span>
		{#if !task}
			<span class="chip refuse">No such task</span>
		{:else if state}
			{#each HEAD_COUNTS as one (one.key)}
				{#if state[one.key]}<span class="chip {STATES[one.state].tone}" data-state={one.state} data-count={state[one.key]} title={one.title}
						>{state[one.key]} {one.word}</span
					>{/if}
			{/each}
			{#if state.closed && !HEAD_COUNTS.some((one) => one.key !== 'exist' && state[one.key])}<span class="chip {STATES.current.tone}" data-state="current" title={STATES.current.title}>{STATES.current.label}</span>{/if}
		{/if}
	</header>

	<div class="row meta text-secondary">
		<label class="row">Name <input bind:value={step.name} oninput={edited} /></label>
		<RenameId kind="step" id={step.id} onrenamed={(id) => select({ step: id }, { replace: true })} />
		<ColourPick id={step.id} shown={stepColour(index, step.id)} />
		<span class="grow"></span>
		<button class="quiet" disabled={Boolean(refused(-1))} onclick={() => move(-1)} title={refused(-1) || 'move up'}
			>↑</button
		>
		<button class="quiet" disabled={Boolean(refused(1))} onclick={() => move(1)} title={refused(1) || 'move down'}
			>↓</button
		>
		<button class="quiet danger" onclick={remove}>{ACTIONS.remove}</button>
	</div>

	<StepFacts {step} {task} {last} {active} outputs={outputs.filter(([name]) => there[name]).map(([name]) => [name, there[name]])} />

	{#if mark}
		<AgentChanged
			name={mark.author}
			time={mark.time}
			text={mark.words.text}
			title={mark.words.title}
			kind="step"
			side={mark.side}
			back={() => takeBackStep(step.id)}
			refused={agentWrites.refused[step.id] ?? null}
			seen={() => seenStep(step.id)}
			away={() => title?.focus()}
		/>
	{/if}

	{#if task}
		<Section name="inputs" title="Inputs" summary={counts ? `${counts.final ? '' : '≈ '}${counts.primary} ${counts.primary === 1 ? 'job' : 'jobs'}` : ''}>
			<!-- The primary argument first: it says how many jobs the step has. -->
			<div class="band primary" data-argument={task.primary.name} data-of={step.id} data-testid="binding-primary">
				<div class="sentence">
					<span class="words">{BINDING.runsOncePer}</span>
					<span class="token" title="{task.primary.name}: {task.primary.description || ''}"
						><NodeIcon type={task.primary.accepts.type} />{per}</span
					>
					<span class="words">from</span>
					<Entries entries={step.primary.from} before={index} />
					<span class="grow"></span>
					<button
						class="jobs"
						data-testid="primary-count"
						data-count={counts?.primary ?? null}
						onclick={() => highlight(task.primary.name)}
						title="One job for each {per}: show them in the dataset"
						>{#if counts && !counts.final}<span
								data-testid="counts-pending"
								title="Not final: a step that this one selects from has not run, so the count can change.">≈</span
							>{/if}<b>{counts?.primary ?? '…'}</b> {counts?.primary === 1 ? 'job' : 'jobs'}</button
					>
					{#if primarySeconds !== null}<span
							class="muted time"
							data-testid="primary-time"
							data-seconds={Math.round(primarySeconds)}
							title={STEP_RUNS.timeTitle}>{roughly(primarySeconds)}</span
						>{/if}
				</div>
				<Where holder={step.primary} advanced />
			</div>

			{#each Object.entries(task.secondary || {}) as [name, argument]}
				{@const mode = modeOf(name)}
				{@const relationCounts = counts?.secondary?.[name] || []}
				{@const type = noun(argument)}
				<div class="band" data-argument={name} data-of={step.id} data-testid="binding" data-mode={mode}>
					<div class="sentence">
						<span class="name" title={argument.description || ''}><NodeIcon type={argument.accepts.type} /><b>{name}</b></span>
						{#if argument.many || argument.optional}
							<span class="muted small">{[argument.many ? 'one or more' : '', argument.optional ? 'optional' : ''].filter(Boolean).join(', ')}</span>
						{/if}
						{#if showsMode(name, argument)}
							<select
								aria-label="how {name} takes its node"
								data-testid="mode"
								value={mode}
								onchange={(event) => setMode(name, event.target.value)}
								title={BINDING_MODES[mode].title}
							>
								{#each Object.entries(BINDING_MODES) as [value, words]}
									<option {value}>{value === 'default' && !argument.default ? noDefaultText(argument) : words.label}</option>
								{/each}
							</select>
						{/if}
						<span class="grow"></span>
						{#if mode !== 'related'}
							<Glyph counts={relationCounts[0]} many={argument.many} optional={argument.optional} {type} {per} />
						{/if}
						<button class="quiet small" onclick={() => highlight(name)} title={STEP.showInDataset}
							>{selected(name)} {selected(name) === 1 ? type : plural(type)}</button
						>
					</div>
					{#if !showsMode(name, argument)}
						<div class="sentence">
							<span class="auto" data-testid="auto">{autoText(argument, task.primary.name)}</span>
							<button class="link small" data-testid="override" onclick={() => (overridden[name] = true)}
								>{BINDING.override}</button
							>
						</div>
					{:else}
						{#if mode === 'default'}
							<div class="sentence">
								<span class="auto">{autoText(argument, task.primary.name) ?? noDefaultText(argument)}</span>
								{#if argument.default}
									<button class="link small" data-testid="back-to-auto" onclick={() => (overridden[name] = false)}
										>{BINDING.backToAuto}</button
									>
								{/if}
							</div>
						{:else if mode === 'from'}
							<div class="sentence"><Entries entries={step.secondary[name].from} before={index} /></div>
						{/if}
						{#if mode === 'from'}
							<Where holder={step.secondary[name]} advanced />
						{:else if mode === 'related'}
							{#each step.secondary[name].related as relation, at}
								<div class="relation">
									<div class="sentence">
										<span class="words">{at === 0 ? `the ${type}` : 'then'}</span>
										<select
											aria-label="relation"
											value={relation.type}
											onchange={(event) => {
												relation.type = event.target.value;
												edited();
											}}
											title={RELATIONS[relation.type]?.title}
										>
											{#each RELATION_TYPES as value}<option {value}>{RELATIONS[value].label}</option>{/each}
										</select>
										{#if at === 0 && Object.keys(task.secondary).length > 1}
											<span class="words">· it is</span>
											<select
												aria-label="the node that the first relation starts from"
												value={step.secondary[name].anchor ?? ''}
												onchange={(event) => {
													if (event.target.value) step.secondary[name].anchor = event.target.value;
													else delete step.secondary[name].anchor;
													edited();
												}}
												title={STEP.relationStart}
											>
												<option value="">{task.primary.name}</option>
												{#each Object.keys(task.secondary).filter((other) => other !== name) as other}
													<option>{other}</option>
												{/each}
											</select>
										{/if}
										<span class="words">in</span>
										<Entries entries={relation.from} before={index} />
										<span class="grow"></span>
										<Glyph counts={relationCounts[at]} many={argument.many} optional={argument.optional} {type} {per} />
										{#if step.secondary[name].related.length > 1}
											<button
												class="quiet"
												aria-label={STEP.removeRelation}
												title={STEP.removeRelation}
												onclick={() => {
													step.secondary[name].related.splice(at, 1);
													edited();
												}}>×</button
											>
										{/if}
									</div>
									<Where holder={relation} advanced />
								</div>
							{/each}
							<button
								class="quiet small add-relation"
								onclick={() => {
									step.secondary[name].related.push({ type: 'descendant_of', from: [] });
									edited();
								}}>+ relation</button
							>
						{/if}
					{/if}
				</div>
			{/each}

			{#if example}
				<div
					class="example small"
					data-testid="binding-example"
					data-kind={example.ran ? 'job' : 'candidate'}
					title={example.ran
						? 'The inputs of one job of this step that ran, which the step still selects.'
						: 'The first input of the next run: no job that ran matches the workflow as it is now.'}
				>
					<span class="muted">{example.ran ? BINDING.example : BINDING.firstInput}</span>
					<button class="node" onclick={() => select({ node: nodeKey(example.primary), step: step.id }, { link: true })}
						><NodeIcon type={task.primary.accepts.type} />{refText(example.primary)}</button
					>
					{#each example.secondary as one}
						{#each one.refs as ref}
							<span class="muted">+</span>
							<button class="node" title={one.name} onclick={() => select({ node: nodeKey(ref), step: step.id }, { link: true })}
								><NodeIcon type={task.secondary?.[one.name]?.accepts?.type} />{refText(ref, example.primary.path)}</button
							>
						{/each}
					{/each}
				</div>
			{/if}
			{#each reasons.slice(0, 4) as reason}
				<div class="notice {reason.kind === 'blocked' ? 'warn' : ''} small" data-testid="not-made" data-kind={reason.kind}>
					{reason.count}
					{STATES[reason.kind].word}: {reason.text}
					<button
						class="link mono"
						title={STEP.showNode}
						onclick={() => select({ node: nodeKey(reason.primary), step: step.id }, { link: true })}
						>{reason.primary.path}{reason.primary.id ? ` · ${reason.primary.id}` : ''}</button
					>{reason.count > 1 ? ', …' : ''}
				</div>
			{/each}
		</Section>

		<div class="task card" data-testid="task-card">
			<div class="row">
				<b class="task-name">{task.name}</b>
				{#if about}<About text={about} label={STEP_RUNS.about(task.name)} name={task.name} />{/if}
				<span class="muted small">{step.task.package} {step.task.version}</span>
			</div>
			<Section name="docs" title="Docs" summary="what the task package says" folded>
				<TaskDoc {task} reference={step.task} link />
			</Section>
		</div>

		<Section name="parameters" title="Parameters" summary={values ? `${values} set` : 'Defaults'}>
			<ParameterForm
				schema={task.parameters}
				values={step.parameters}
				readable={flow.preview?.readable?.[step.id] || []}
			/>
		</Section>

		<Section name="outputs" title="Outputs" summary={outputs.map(([name]) => name).join(' · ')}>
			{#if outputs.length === 0 && !task.other_outputs}
				<span class="muted small">The task creates no node.</span>
			{/if}
			<div class="outputs">
				{#each outputs as [name, output]}
					<button
						class="output"
						data-testid="output"
						data-output={name}
						data-count={there[name] || 0}
						data-next={coming[name] || 0}
						data-again={again[name] || 0}
						onclick={() => look('out')}
						title={STEP.showInDataset}
						><NodeIcon type={output.type} /><b>{name}</b>
						<span class="num">· {there[name] || 0}</span>{#if coming[name]}<span class="more" title={STATES.new.title}> · +{coming[name]} next run</span
						>{/if}{#if again[name]}<span class="again" title={STATES.rerun.title}> · {again[name]} {STATES.rerun.word}</span>{/if}</button
					>
					<span class="row path-cell">
						{#if output.promise === 'exact' && output.path}
							<span
								class="mono muted path"
								title="The path of the node of each job, inside the {output.in || 'node'} of the job. A part in braces reads a parameter or the name of an input: {'{unit.name}'}, {'{label_name}'}."
								>{output.path}</span
							>
						{:else if output.promise === 'exact'}
							<span class="muted small path">{STEP.perJob}</span>
						{:else}
							<span class="muted small path">{STEP.maybe}</span>
						{/if}
						{#if agentRuns[name]}
							{@const run = agentRuns[name]}
							<span class="grow"></span>
							<span class="by" data-testid="output-agent" data-output={name} data-run={run.run}
								><AgentMark name={run.author.name} /><span class="muted">·</span><LinkButton
									title={AGENT_CHANGED.runTitle(run.author.name, run.number)}
									onclick={() => openRun(run.run, { link: true })}>{AGENT_CHANGED.run(run.number)}</LinkButton
								></span
							>
						{/if}
					</span>
				{/each}
			</div>
			{#if task.other_outputs}
				<div class="muted small">The task can create nodes that its manifest does not name.</div>
			{/if}
			<label class="row toggle" title={INTERMEDIATE_TOGGLE.title}
				><input
					type="checkbox"
					data-testid="intermediate-toggle"
					checked={step.temporary || false}
					onchange={(event) => {
						if (event.target.checked) step.temporary = true;
						else delete step.temporary;
						edited();
					}}
				/>{INTERMEDIATE_TOGGLE.label}</label
			>
		</Section>

		<Section name="example" title={STEP_RUNS.example} folded>
			<ExampleOutput {step} outputs={outputs.map(([name]) => name)} near={example?.primary?.path ?? null} names={Object.keys(runNotes)} />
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
		gap: 10px;
	}
	/* The head of a step in its colour: the band of its card, and a line of the colour
	   under it (board U2-B). */
	.head {
		gap: 8px;
		padding: 8px 10px;
		border-radius: var(--radius) var(--radius) 0 0;
		background: color-mix(in srgb, var(--step) var(--step-band), var(--card));
		border-bottom: 2px solid var(--step);
	}
	.step.temporary .head {
		border-left: 3px solid var(--temp);
		padding-left: 8px;
	}
	.number {
		flex: none;
		width: 22px;
		height: 22px;
		border-radius: 50%;
		background: var(--step);
		color: #fff;
		font-size: var(--text-sm);
		font-weight: var(--weight-bold);
		display: flex;
		align-items: center;
		justify-content: center;
	}
	.meta {
		gap: 12px;
		font-size: var(--text-sm);
	}
	/* A binding: a sentence of tokens, a band of its own. */
	.band {
		display: flex;
		flex-direction: column;
		gap: 6px;
		padding: 8px 10px;
		border: 1px solid var(--line);
		border-radius: var(--radius-lg);
		background: var(--card);
	}
	.band.primary {
		border-left: 3px solid var(--step);
	}
	.sentence {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 6px;
		min-width: 0;
	}
	.words {
		color: var(--ink-2);
	}
	.primary .sentence {
		font-size: var(--text-lg);
	}
	.token {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		font-weight: var(--weight-bold);
		color: var(--ink);
	}
	.name {
		display: inline-flex;
		align-items: center;
		gap: 4px;
	}
	.jobs {
		font-size: var(--text-md);
		white-space: nowrap;
	}
	.jobs b {
		font-variant-numeric: tabular-nums;
	}
	.time {
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
	}
	.auto {
		color: var(--ink-2);
	}
	.relation {
		border-left: 2px solid var(--line);
		padding-left: 8px;
		display: flex;
		flex-direction: column;
		gap: 3px;
	}
	.add-relation {
		align-self: flex-start;
	}
	.example {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 6px;
		padding: 2px 2px;
	}
	.node {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		font-family: var(--mono);
		font-size: var(--text-sm);
		padding: 1px 6px;
		border-radius: var(--radius-sm);
	}
	.task {
		display: flex;
		flex-direction: column;
		gap: 4px;
	}
	.task-name {
		font-family: var(--mono);
		font-size: var(--text-md);
	}
	.outputs {
		display: grid;
		grid-template-columns: max-content 1fr;
		gap: 6px 12px;
		align-items: center;
	}
	.output {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		border-radius: 999px;
		padding: 1px 10px 1px 8px;
		justify-self: start;
	}
	.output .num {
		font-variant-numeric: tabular-nums;
		color: var(--ink-2);
	}
	.more {
		color: var(--ink);
		font-weight: var(--weight-bold);
	}
	.again {
		color: var(--ink);
		font-weight: var(--weight-bold);
	}
	.path {
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.path-cell {
		min-width: 0;
	}
	.by {
		flex: none;
		display: inline-flex;
		align-items: center;
		gap: 6px;
	}
	.toggle {
		color: var(--ink-2);
	}
	.link {
		border: none;
		background: none;
		padding: 0;
		color: var(--ink);
		font-weight: var(--weight-bold);
		text-decoration: underline;
		text-decoration-color: var(--underline);
		text-underline-offset: 3px;
		cursor: pointer;
	}
	.link:hover {
		text-decoration-color: var(--ink);
	}
	.notice .link {
		color: inherit;
		text-decoration: underline;
	}
</style>
