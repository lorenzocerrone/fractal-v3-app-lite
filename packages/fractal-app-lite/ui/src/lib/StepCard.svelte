<script>
	// One step of the workflow: its task, where each node argument takes its node, and
	// its parameters. The counts beside each part come from the engine, on the draft.
	import { taskOf } from './stores/catalog.svelte.js';
	import { page } from './stores/page.svelte.js';
	import { flow, stepState, stepCounts, edited, replace } from './stores/workflow.svelte.js';
	import { renameId } from './workflow/refs.js';
	import Entries from './Entries.svelte';
	import Where from './Where.svelte';
	import Glyph from './Glyph.svelte';
	import ParameterForm from './ParameterForm.svelte';

	let { step, index } = $props();

	const task = $derived(taskOf(step.task));
	const state = $derived(stepState(step.id));
	const counts = $derived(stepCounts(step.id));
	const open = $derived(flow.open === step.id);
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

	// The rename of the id of the step, with each reference to it.
	let renaming = $state(null); // the new id while the user writes it
	const rename = $derived.by(() => {
		if (renaming === null || renaming === step.id) return { changed: [], error: null };
		try {
			return { ...renameId($state.snapshot(flow.draft), 'step', step.id, renaming.trim()), error: null };
		} catch (error) {
			return { changed: [], error: error.message };
		}
	});

	function applyRename() {
		if (rename.error || !rename.workflow) return;
		const id = renaming.trim();
		replace(rename.workflow);
		flow.open = id;
		renaming = null;
	}

	function move(by) {
		const steps = flow.draft.steps;
		const [one] = steps.splice(index, 1);
		steps.splice(index + by, 0, one);
		edited();
	}

	function remove() {
		flow.draft.steps.splice(index, 1);
		edited();
	}

	function highlight(argument) {
		flow.highlight = { step: step.id, argument };
		page.tab = 'dataset';
	}
	const selected = (argument) => flow.preview?.selected?.[step.id]?.[argument]?.length ?? 0;
</script>

<section class="card step" class:open class:temporary={step.temporary}>
	<header
		class="row"
		role="button"
		tabindex="0"
		onclick={() => (flow.open = open ? null : step.id)}
		onkeydown={(event) => event.key === 'Enter' && (flow.open = open ? null : step.id)}
	>
		<span class="caret">{open ? '▾' : '▸'}</span>
		<h3>{step.name || step.id}</h3>
		<span class="chip mono">{step.task.name}</span>
		{#if step.temporary}<span class="chip temp">temporary</span>{/if}
		<span class="grow"></span>
		{#if !task}
			<span class="chip refuse">no such task</span>
		{:else if state}
			{#if state.jobs}<span class="chip accent" title="jobs that a run starts now">{state.jobs} to run</span>{/if}
			{#if state.exist}<span class="chip ok" title="applied jobs">{state.exist} exist</span>{/if}
			{#if state.waiting}<span class="chip" title="candidates that wait for another job">{state.waiting} waiting</span>{/if}
			{#if state.blocked}<span class="chip warn" title="candidates with no node for an argument">{state.blocked} blocked</span>{/if}
			{#if state.refused}<span class="chip refuse">{state.refused} refused</span>{/if}
			{#if state.closed}<span class="chip ok">closed</span>{/if}
		{/if}
	</header>

	{#if open}
		<div class="body">
			<div class="row meta">
				<label class="row">name <input bind:value={step.name} oninput={edited} /></label>
				{#if renaming === null}
					<span class="muted mono">id {step.id}</span>
					<button class="quiet small" onclick={() => (renaming = step.id)}>rename</button>
				{:else}
					<label class="row"
						>id <input class="mono" aria-label="new id" bind:value={renaming} size="14" /></label
					>
					<button class="small" disabled={Boolean(rename.error) || renaming === step.id} onclick={applyRename}
						>Rename</button
					>
					<button class="quiet small" onclick={() => (renaming = null)}>cancel</button>
				{/if}
				<span class="muted small">{step.task.package} {step.task.version}</span>
				<label class="row" title="The run removes the data of the nodes of a temporary step when no later job needs it"
					><input
						type="checkbox"
						checked={step.temporary || false}
						onchange={(event) => {
							if (event.target.checked) step.temporary = true;
							else delete step.temporary;
							edited();
						}}
					/>temporary</label
				>
				<span class="grow"></span>
				<button class="quiet" disabled={index === 0} onclick={() => move(-1)} title="move up">↑</button>
				<button
					class="quiet"
					disabled={index === flow.draft.steps.length - 1}
					onclick={() => move(1)}
					title="move down">↓</button
				>
				<button class="quiet danger" onclick={remove}>remove</button>
			</div>

			{#if renaming !== null && renaming !== step.id}
				<div class="notice small {rename.error ? 'warn' : 'ok'}" data-testid="rename">
					{#if rename.error}{rename.error}{:else if rename.changed.length}The rename changes {rename.changed.length}
						{rename.changed.length === 1 ? 'reference' : 'references'}:
						<ul>
							{#each rename.changed as place}<li class="mono">{place}</li>{/each}
						</ul>
					{:else}No other step names this step.{/if}
				</div>
			{/if}

			{#if task}
				{#if task.description}<p class="muted small about">{task.description}</p>{/if}
				<div class="cap">node arguments</div>
				<div class="inputs">
					<div class="keyword">
						<b>{task.primary.name}</b>
						<span class="muted small">primary · {task.primary.accepts.type}</span>
					</div>
					<div class="control">
						<Entries entries={step.primary.from} before={index} />
						<Where holder={step.primary} />
					</div>
					<div class="count">
						<button class="chip" onclick={() => highlight(task.primary.name)} title="show in the dataset"
							>{counts?.primary ?? '…'} candidates</button
						>
					</div>

					{#each Object.entries(task.secondary || {}) as [name, argument]}
						{@const mode = modeOf(name)}
						{@const relationCounts = counts?.secondary?.[name] || []}
						<div class="keyword">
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
					<div class="muted small">
						The counts are not final: a step that a selection names is not closed.
					</div>
				{/if}

				<div class="cap">parameters</div>
				<ParameterForm
					schema={task.parameters}
					values={step.parameters}
					readable={flow.preview?.readable?.[step.id] || []}
				/>

				{#if Object.keys(task.outputs || {}).length}
					<div class="cap">outputs</div>
					<div class="row">
						{#each Object.entries(task.outputs) as [name, output]}
							<span class="chip" title={output.promise === 'exact' ? `${output.name} at ${output.path ?? '(a value)'}` : 'the task says which nodes when it runs'}
								>{name} · {output.type}{output.promise === 'maybe' ? ' · maybe' : ''}</span
							>
						{/each}
					</div>
				{/if}
			{:else}
				<div class="notice">
					No registered manifest has the task {step.task.package}
					{step.task.name}
					{step.task.version}.
				</div>
			{/if}

			{#each reasons.slice(0, 4) as reason}
				<div class="notice {reason.kind === 'blocked' ? 'warn' : ''} small">
					{reason.kind} ×{reason.count}: {reason.text}
					<span class="mono">({reason.primary.path}{reason.primary.id ? ` ${reason.primary.id}` : ''}{reason.count > 1 ? ', …' : ''})</span>
				</div>
			{/each}
		</div>
	{/if}
</section>

<style>
	.step {
		padding: 0;
	}
	.step.temporary {
		border-left: 3px solid var(--temp);
	}
	.step.open {
		border-color: var(--accent);
	}
	header {
		padding: 8px 12px;
		cursor: pointer;
		user-select: none;
	}
	.caret {
		color: var(--muted);
		width: 10px;
	}
	.body {
		border-top: 1px solid var(--line);
		padding: 10px 12px 12px;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	.meta {
		gap: 12px;
	}
	.about {
		margin: 0;
	}
	.inputs {
		display: grid;
		grid-template-columns: 130px 1fr max-content;
		gap: 8px 12px;
		align-items: start;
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
	.count {
		display: flex;
		flex-direction: column;
		align-items: flex-end;
		gap: 4px;
	}
	.count button.chip {
		cursor: pointer;
	}
	.relation {
		border-left: 2px solid var(--line);
		padding-left: 8px;
		display: flex;
		flex-direction: column;
		gap: 3px;
	}
</style>
