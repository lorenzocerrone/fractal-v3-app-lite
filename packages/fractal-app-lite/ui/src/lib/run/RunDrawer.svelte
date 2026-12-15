<script>
	// The status line of the runs, at the bottom of the workspace, always on the page:
	// the run that goes on, or the last one, with its state, its jobs that ended of
	// all of them and its failed jobs. It opens the run in the centre, and is selected
	// while the centre shows it. At the right, the last run that ended while another
	// goes on, and the history. `data-kind` says what the next run does, as the Run
	// button: a test reads it.
	//
	// A run that goes on and that the centre does not show, as a run that another
	// started (an agent, another window): the line says who started it, and offers it
	// by its name at the right. It never takes the centre. A run that starts is said in
	// a polite status region; the focus stays where it is. A comparison that waits for
	// the choice of the person is at the right too, with who asks and "Open"
	// (`versions/CompareOffer.svelte`). What an agent does in the project is said
	// there too (`agent/said.js`).
	import { untrack } from 'svelte';
	import { page } from '../stores/page.svelte.js';
	import { history } from '../stores/runs.svelte.js';
	import { inCentre, openRun, select } from '../stores/selection.svelte.js';
	import { flow } from '../stores/workflow.svelte.js';
	import CompareOffer from '../versions/CompareOffer.svelte';
	import AgentMark from '../agent/AgentMark.svelte';
	import { agent as acts } from '../agent/activity.svelte.js';
	import { newsOf } from '../agent/said.js';
	import { planTotals } from './runButton.js';
	import { stepProgress } from './progress.js';
	import { RUNS, RUN_VIEW, RUN_STATUS, STATES, VERSIONS, runStateOf, runStateLabel } from '../words.js';

	const plan = $derived(
		!flow.preview
			? 'loading'
			: flow.preview.error
				? 'invalid'
				: (flow.preview?.check || []).length
					? 'refused'
					: planTotals(flow.preview)?.nothing
						? 'nothing'
						: 'ready'
	);

	// The run of the line: the one that goes on, or the last one. Its job records,
	// when the page holds them, say the jobs that run.
	const active = $derived(history.runs.find((one) => one.state === 'active') ?? null);
	const run = $derived(active ?? history.runs[0] ?? null);
	const counts = $derived.by(() => {
		if (!run) return null;
		const jobs = history.run?.run === run.run ? (history.run.jobs ?? null) : null;
		const steps = Object.values(stepProgress(run, jobs));
		const sum = (key) => steps.reduce((total, step) => total + step[key], 0);
		return { ended: sum('done') + sum('failed'), total: sum('total'), failed: sum('failed') };
	});
	// The last run that ended, while another goes on.
	const last = $derived(active ? (history.runs.find((one) => one.state !== 'active') ?? null) : null);

	const centre = $derived(inCentre());
	const runInCentre = $derived(centre.kind === 'run' && Boolean(run) && history.run?.run === run.run);
	const historyInCentre = $derived(centre.kind === 'history');
	// The run that goes on, when the centre does not show it: the link at the right.
	const offered = $derived(active && !runInCentre ? active : null);

	// Who started a run: an agent, with its mark. A person has no mark.
	const agentOf = (one) => (one?.author?.kind === 'agent' ? one.author.name || VERSIONS.agent : null);
	const agent = $derived(agentOf(run));

	// The polite status region says a run that starts. The runs that the page found
	// when it entered the project are no news: only a run that started after.
	let said = $state('');
	// The run of the line: the link at the right goes when its run enters the centre,
	// and the focus goes to this button, which shows the same run.
	let line = $state(null);
	let seen = { name: null, since: 0, told: new Set() };
	$effect(() => {
		const name = page.name;
		if (seen.name !== name) seen = { name, since: Date.now(), told: new Set() };
		for (const one of history.runs) {
			if (one.state !== 'active' || seen.told.has(one.run)) continue;
			seen.told.add(one.run);
			if (Date.parse(one.started) >= seen.since) said = RUN_STATUS.started(one.number, agentOf(one));
		}
	});
	// A new action of an agent (the button of the top bar lists it). A run and a
	// comparison are said above, in their own words.
	let heard = untrack(() => acts.lines.at(-1)?.id ?? 0);
	$effect(() => {
		const { text, last } = newsOf(acts.lines, heard);
		heard = last;
		if (text) said = text;
	});
</script>

<section class="status" aria-label={RUN_VIEW.status} data-testid="run-status" data-kind={plan}>
	<b class="title">{RUNS.title}</b>
	{#if run}
		<button
			bind:this={line}
			class="run"
			class:in-centre={runInCentre}
			aria-current={runInCentre ? 'true' : undefined}
			title={RUN_VIEW.showRun}
			data-testid="status-run"
			data-run={run.run}
			data-state={runStateOf(run)}
			data-done={counts.ended}
			data-total={counts.total}
			data-failed={counts.failed}
			onclick={() => openRun(run.run, { link: true })}
		>
			{#if agent}
				<AgentMark name={agent} title={RUN_STATUS.startedBy(agent)} data-testid="status-author" />
				<span aria-hidden="true">·</span>
			{/if}
			<span>{RUNS.run(run.number)}</span>
			<span aria-hidden="true">·</span>
			<b class="state {runStateOf(run)}" title={run.error || null}>{runStateLabel(run)}</b>
			{#if counts.total}
				<span aria-hidden="true">·</span>
				<span title={RUN_VIEW.ofTitle}>{RUN_VIEW.of(counts.ended, counts.total)}</span>
			{/if}
			{#if counts.failed}
				<span aria-hidden="true">·</span>
				<span class="failed">{counts.failed} {STATES.failed.word}</span>
			{/if}
		</button>
	{:else}
		<span class="muted">{RUNS.noRun}</span>
	{/if}
	<span class="grow"></span>
	<CompareOffer onsay={(text) => (said = text)} />
	{#if offered}
		<button
			class="link"
			title={RUN_STATUS.otherTitle(offered.number)}
			data-testid="status-other"
			data-run={offered.run}
			onclick={() => {
				openRun(offered.run, { link: true });
				line?.focus();
			}}>{RUNS.run(offered.number)}</button
		>
	{:else if last}
		<button class="link" title={RUN_VIEW.lastRunTitle} data-testid="status-last" onclick={() => openRun(last.run, { link: true })}
			>{RUNS.run(last.number)}</button
		>
	{/if}
	<button
		class="link"
		class:in-centre={historyInCentre}
		aria-current={historyInCentre ? 'true' : undefined}
		title={RUN_VIEW.historyTitle}
		data-testid="status-history"
		data-count={history.runs.length}
		onclick={() => select({ show: 'history' }, { link: true })}>{RUNS.history}</button
	>
	<span class="said" role="status" aria-live="polite" data-testid="status-said">{said}</span>
</section>

<style>
	.status {
		display: flex;
		align-items: center;
		gap: 14px;
		height: 32px;
		padding: 0 16px;
		background: var(--card);
		border-top: 1px solid var(--line);
		font-size: var(--text-sm);
		white-space: nowrap;
		overflow: hidden;
	}
	/* In a narrow window the run gives way, and the links at the right stay. */
	.status > :global(*) {
		flex: none;
	}
	.status > .run {
		flex: 0 1 auto;
		overflow: hidden;
	}
	.status > .run > :global(*) {
		flex: none;
	}
	/* The status region: read by a screen reader, not shown. */
	.status > .said {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}
	.grow {
		flex: 1 1 0;
		min-width: 0;
	}
	.title {
		font-weight: var(--weight-title);
	}
	/* The run of the line: words on the line, with the dark border while the centre
	   shows it. */
	.run {
		display: flex;
		align-items: center;
		gap: 5px;
		min-width: 0;
		height: 24px;
		padding: 0 8px;
		border: 1.5px solid transparent;
		border-radius: var(--radius-sm);
		background: none;
		color: var(--muted);
		font-size: inherit;
	}
	.run:hover:not(.in-centre) {
		border-color: var(--edge);
	}
	.run.in-centre {
		border-color: var(--ink);
	}
	.state {
		color: var(--ink);
		font-weight: var(--weight-bold);
	}
	.state.complete {
		color: var(--state-exists);
	}
	.state.incomplete {
		color: var(--state-blocked);
	}
	.state.stopped,
	.state.failed,
	.failed {
		color: var(--state-failed);
	}
	.failed {
		font-weight: var(--weight-bold);
	}
	/* The links of the line: dark, bold, a thin grey underline. */
	.link {
		border: none;
		background: none;
		padding: 0;
		color: var(--ink);
		font-size: inherit;
		font-weight: var(--weight-bold);
		text-decoration: underline;
		text-decoration-color: var(--underline);
		text-decoration-thickness: 1px;
		text-underline-offset: 3px;
	}
	.link:hover,
	.link.in-centre {
		text-decoration-color: var(--ink);
	}
</style>
