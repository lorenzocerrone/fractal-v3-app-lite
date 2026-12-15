<script>
	// The strip of facts of a step, under its title (boards T2 and T3): its last run
	// and its next run, each a link (the run in the centre; the workflow with the plan
	// of the next run), its inputs and its outputs. While a run goes on, "Now" says
	// the run and how far it is for this step, and "Edits" that an edit goes to the
	// next run.
	import LinkButton from '../run/LinkButton.svelte';
	import { lastRun } from '../run/lastRun.svelte.js';
	import { timeOf, roughly } from '../run/times.js';
	import { history } from '../stores/runs.svelte.js';
	import { select, openRun } from '../stores/selection.svelte.js';
	import { flow, stepState, stepCounts } from '../stores/workflow.svelte.js';
	import { scanColour, stepColourOf } from '../ui/index.js';
	import { runProgress } from '../workflow/graph.js';
	import { RUNS, STEP_RUNS } from '../words.js';
	import { entryText, counted, noun } from './bindings.js';
	import { ranIn, countsIn } from './stepRuns.js';

	// `step`: the step of the draft. `task`: its task, or null. `last`: the summary of
	// the last run of the step, or null. `active`: the summary of the run that goes
	// on, or null. `outputs`: `[name, count]` of the outputs that exist.
	let { step, task, last = null, active = null, outputs = [] } = $props();

	const state = $derived(stepState(step.id));
	const counts = $derived(stepCounts(step.id));
	const when = (text) => (text ? new Date(text).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' }) : '');

	// The next run of the step: its jobs, as the Run button counts them, and their time.
	const nextJobs = $derived(state ? (state.jobs || 0) + (state.waiting || 0) : null);
	const nextSeconds = $derived(nextJobs ? timeOf({ [step.id]: nextJobs }, lastRun.times) : null);
	const nextText = $derived(
		!flow.preview || flow.stale || nextJobs === null
			? '…'
			: nextJobs
				? [STEP_RUNS.jobs(nextJobs), nextSeconds === null ? '' : roughly(nextSeconds)].filter(Boolean).join(' · ')
				: STEP_RUNS.nothing
	);

	// The run that goes on, for this step: the jobs that ended of all its jobs.
	const now = $derived(active ? (runProgress(history.runs, history.run).steps[step.id] ?? null) : null);
	const lastFailed = $derived(last ? (countsIn(last, step.id)?.failed ?? 0) : 0);
	const oldest = $derived(history.runs.at(-1) ?? null);

	const showPlan = () => select({ show: 'workflow' }, { link: true });

	// Where the step takes its inputs: the steps and the scans of `from`.
	const sources = $derived(
		(step.primary?.from || []).map((entry) => ({
			text: entryText(entry, flow.draft.steps),
			name: entry.step !== undefined ? (flow.draft.steps.find((one) => one.id === entry.step)?.name ?? entry.step) : null,
			colour: entry.step !== undefined ? stepColourOf(flow.draft, entry.step) : entry.scan !== undefined ? scanColour(entry.scan) : null
		}))
	);
</script>

<section class="facts" aria-label={STEP_RUNS.facts} data-testid="step-facts">
	{#if active}
		<div class="fact" data-fact="now">
			<span class="label">{STEP_RUNS.now}</span>
			<span class="value nowrap"
				><LinkButton data-testid="fact-now" data-run={active.run} onclick={() => openRun(active.run, { link: true })}
					>{RUNS.run(active.number)}</LinkButton
				>{#if now?.total}<span data-testid="fact-now-jobs" data-done={now.done + now.failed} data-total={now.total}
						>{' · '}{STEP_RUNS.of(now.done + now.failed, now.total)}</span
					>{/if}{#if now?.failed}{' · '}<span class="refuse" data-testid="fact-now-failed" data-count={now.failed}
						>{STEP_RUNS.failed(now.failed)}</span
					>{/if}</span
			>
		</div>
		<div class="fact" data-fact="edits">
			<span class="label">{STEP_RUNS.edits}</span>
			<span class="value"
				><button class="runs" data-testid="fact-edits" title={STEP_RUNS.editsTitle(active.number)} onclick={showPlan}
					>{STEP_RUNS.nextRunWord}</button
				></span
			>
		</div>
	{:else}
		<div class="fact" data-fact="last">
			<span class="label">{STEP_RUNS.lastRun}</span>
			<span class="value lines">
				{#if last}
					<span class="nowrap"
						><LinkButton
							data-testid="fact-last"
							data-run={last.run}
							data-number={last.number}
							title={STEP_RUNS.lastTitle}
							onclick={() => openRun(last.run, { link: true })}>{RUNS.run(last.number)}</LinkButton
						>
						· {STEP_RUNS.jobs(ranIn(last, step.id))}{#if lastFailed}
							· <span class="refuse">{STEP_RUNS.failed(lastFailed)}</span>{/if}</span
					>
					<span class="muted nowrap">{when(last.ended ?? last.started)}</span>
				{:else if history.more && oldest}
					<span class="muted" data-testid="fact-last" title={STEP_RUNS.beforeTitle}>{STEP_RUNS.before(oldest.number)}</span>
				{:else}
					<span class="muted" data-testid="fact-last">{RUNS.noRun}</span>
				{/if}
			</span>
		</div>
		<div class="fact" data-fact="next">
			<span class="label">{STEP_RUNS.nextRun}</span>
			<span class="value"
				><button
					class={nextJobs ? 'runs' : 'plain'}
					class:stale={flow.stale}
					data-testid="fact-next"
					data-jobs={nextJobs}
					data-seconds={nextSeconds === null ? null : Math.round(nextSeconds)}
					title={STEP_RUNS.nextTitle}
					onclick={showPlan}>{nextText}</button
				></span
			>
		</div>
	{/if}
	{#if task}
		<div class="fact" data-fact="inputs">
			<span class="label">{STEP_RUNS.inputs}</span>
			<span class="value" data-testid="fact-inputs" data-count={counts?.primary ?? null}
				>{#if counts}{counted(counts.primary, noun(task.primary))}{:else}…{/if}{#each sources as source}{' · '}<span
						class="source"
						title={source.text}
						>{#if source.colour}<span class="square" style:background={source.colour} aria-hidden="true"></span>{/if}<strong
							>{source.name ?? source.text}</strong
						></span
					>{/each}</span
			>
		</div>
		<div class="fact" data-fact="outputs">
			<span class="label">{STEP_RUNS.outputs}</span>
			<span class="value lines" data-testid="fact-outputs"
				>{#each outputs as [name, count]}<span class="nowrap"><span class="mono">{name}</span> · {count}</span
					>{:else}<span class="muted">—</span>{/each}</span
			>
		</div>
	{/if}
</section>

<style>
	/* The strip of facts, as in the workflow view: a label in small capitals over a
	   value; the line between two is the strip under them, through a gap. */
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
		font-variant-numeric: tabular-nums;
		min-width: 0;
	}
	.label {
		font-size: var(--text-xs);
		font-weight: var(--weight-bold);
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: var(--muted);
	}
	.nowrap {
		white-space: nowrap;
	}
	/* A value on more than one line: the last run over its date, the outputs. */
	.lines {
		display: flex;
		flex-direction: column;
	}
	.refuse {
		color: var(--refuse);
	}
	/* Runs next: the petrol fill, with white words (board U2-B); a link to the
	   plan of the next run. */
	.runs,
	.plain {
		padding: 1px 7px;
		border: 1px solid var(--accent);
		border-radius: 4px;
		background: var(--accent);
		color: var(--card);
		font: inherit;
		font-weight: var(--weight-bold);
		white-space: nowrap;
		cursor: pointer;
	}
	.plain {
		border-color: transparent;
		background: none;
		color: var(--ink);
		padding: 0;
		font-weight: var(--weight-normal);
		text-decoration: underline;
		text-decoration-color: var(--underline);
		text-underline-offset: 3px;
	}
	.runs:hover {
		text-decoration: underline;
	}
	.stale {
		opacity: 0.6;
	}
	.source {
		display: inline-flex;
		align-items: center;
		gap: 6px;
	}
	.square {
		flex: none;
		width: 9px;
		height: 9px;
		border-radius: 2px;
	}
	strong {
		font-weight: var(--weight-bold);
	}
	.mono {
		font-family: var(--mono);
		font-size: var(--text-sm);
	}
</style>
