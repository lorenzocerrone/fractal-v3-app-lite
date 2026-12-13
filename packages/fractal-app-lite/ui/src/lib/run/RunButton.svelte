<script>
	// The button of the runs, on the bar of the project: it says what the next run
	// does and starts it, and it stops the run that is active. When a run request is
	// refused, it says so, with the way to go on beside it. The count of its jobs, with
	// their time when the last run has one, is a button of its own on it: it shows the
	// workflow in the centre, with the plan of the next run.
	import { run, stop, scan } from '../stores/actions.js';
	import { set } from '../stores/layout.svelte.js';
	import { page } from '../stores/page.svelte.js';
	import { history } from '../stores/runs.svelte.js';
	import { select } from '../stores/selection.svelte.js';
	import { flow } from '../stores/workflow.svelte.js';
	import { lastRun, followLastRun } from './lastRun.svelte.js';
	import { runButton, runProgress, fates } from './runButton.js';
	import { timeOf, planCounts, roughly } from './times.js';
	import RunConfirm from './RunConfirm.svelte';
	import { BAR, SCAN_ACTION, WORKFLOW_VIEW } from '../words.js';

	const active = $derived(history.runs.find((one) => one.state === 'active'));
	// The job records of the active run, when the page holds that run.
	const jobs = $derived(active && history.run?.run === active.run ? history.run.jobs || [] : null);
	let stopped = $state(null); // the run that the user asked to stop
	// The label of a run that can start, in two parts: the action, "Run", and what it
	// does, "60 jobs", quieter. Any other label stays whole.
	const label = $derived.by(() => {
		const at = button.kind === 'ready' ? button.label.indexOf(' · ') : -1;
		return at < 0 ? { head: button.label, more: '' } : { head: button.label.slice(0, at), more: button.label.slice(at + 3) };
	});
	let asking = $state(false);

	// The times of the jobs of the last run that ended: the bar is on the page of a
	// project as long as the project is, so it follows the runs for every pane.
	$effect(() => followLastRun(history.runs, history.run));
	const seconds = $derived(button.kind === 'ready' ? timeOf(planCounts(flow.preview), lastRun.times) : null);

	const button = $derived(
		runButton({
			answer: flow.preview,
			stale: flow.stale,
			busy: page.busy,
			working: page.working,
			active,
			progress: active ? runProgress(active, jobs) : null,
			stopping: Boolean(active) && stopped === active.run
		})
	);

	async function click() {
		if (button.action === 'stop') {
			stopped = active.run;
			await stop(active.run);
		} else if (button.action === 'confirm') asking = true;
		else if (button.action === 'run') await run();
	}

	async function confirmed() {
		asking = false;
		await run();
	}
</script>

<!-- When the only reasons are scans that have not read the raw data, the bar has one
     button, the scan: the run button stays in the page, hidden, with what it says. -->
{#if button.scan}
	<button
		class="run run-big primary"
		data-testid="scan-now"
		disabled={Boolean(page.busy) || Boolean(page.working)}
		title={BAR.scanTitle}
		onclick={() => scan()}>{page.working === 'scan' ? SCAN_ACTION.working : SCAN_ACTION.label}</button
	>
{:else if button.kind === 'refused' || button.kind === 'invalid'}
	<button class="hint" data-testid="run-why" title={BAR.whyTitle} onclick={() => (set('drawerTab', 'plan'), set('drawerOpen', true))}
		>{BAR.why}</button
	>
{/if}
<span class="pair" class:split={Boolean(label.more)} hidden={button.scan}>
	<button
		class="run run-big {button.tone}"
		class:primary={button.tone === 'primary'}
		data-testid="run-button"
		data-kind={button.kind}
		data-jobs={button.jobs}
		data-deletes={button.deletes}
		data-blocked={button.blocked}
		data-reasons={button.reasons.length}
		disabled={button.disabled}
		title={button.title}
		onclick={click}
	>
		{#if button.action === 'stop'}<span class="glyph" aria-hidden="true">■</span>{:else if button.kind === 'ready'}<span
				class="glyph"
				aria-hidden="true">▶</span
			>{/if}
		{#if label.more}{label.head}{:else}{button.label}{/if}
	</button>
	<!-- What the run does ("60 jobs · about 2 min"), quieter, on the same blue: a click
	     shows the plan. -->
	{#if label.more}
		<button
			class="count run-big primary"
			data-testid="run-count"
			data-jobs={button.jobs}
			data-seconds={seconds === null ? null : Math.round(seconds)}
			title={WORKFLOW_VIEW.countTitle}
			onclick={() => select({ show: 'workflow' }, { link: true })}
			>{label.more}{#if seconds !== null}{' · '}{WORKFLOW_VIEW.about(roughly(seconds))}{/if}</button
		>
	{/if}
</span>
{#if asking}
	<RunConfirm refs={fates(flow.preview)?.deleted || []} onconfirm={confirmed} oncancel={() => (asking = false)} />
{/if}

<style>
	.run {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 8px;
		min-width: 132px;
		height: 36px;
		padding: 0 16px 0 13px;
		border-radius: var(--radius-lg);
		font-size: 14px;
		white-space: nowrap;
	}
	.pair {
		display: inline-flex;
	}
	.pair[hidden] {
		display: none;
	}
	.glyph {
		font-size: 11px;
	}
	/* The count joins the button: one blue pill, a thin line between the two. */
	.split .run {
		min-width: 0;
		padding-right: 10px;
		border-top-right-radius: 0;
		border-bottom-right-radius: 0;
	}
	.count {
		height: 36px;
		padding: 0 16px 0 10px;
		border-top-left-radius: 0;
		border-bottom-left-radius: 0;
		border-left-color: color-mix(in srgb, var(--accent-soft) 45%, var(--accent));
		font-size: 14px;
		font-weight: var(--weight-medium);
		white-space: nowrap;
	}
	.count.primary {
		color: var(--accent-soft);
	}
	/* Stop: white, with the red of a run that ends now. */
	.run.danger {
		border-color: var(--refuse);
		color: var(--refuse);
		font-weight: var(--weight-bold);
	}
	.hint {
		height: 36px;
		border-color: var(--warn);
		color: var(--warn);
		background: var(--warn-soft);
		white-space: nowrap;
	}
</style>
