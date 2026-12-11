<script>
	// The button of the runs, on the bar of the project: it says what the next run
	// does and starts it, and it stops the run that is active. When a run request is
	// refused, it says so, with the way to go on beside it.
	import { run, stop, scan } from '../stores/actions.js';
	import { set } from '../stores/layout.svelte.js';
	import { page } from '../stores/page.svelte.js';
	import { history } from '../stores/runs.svelte.js';
	import { flow } from '../stores/workflow.svelte.js';
	import { runButton, runProgress, fates } from './runButton.js';
	import RunConfirm from './RunConfirm.svelte';
	import { BAR, SCAN_ACTION } from '../words.js';

	const active = $derived(history.runs.find((one) => one.state === 'active'));
	// The job records of the active run, when the page holds that run.
	const jobs = $derived(active && history.run?.run === active.run ? history.run.jobs || [] : null);
	let stopped = $state(null); // the run that the user asked to stop
	let asking = $state(false);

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
<button
	class="run run-big {button.tone}"
	class:primary={button.tone === 'primary'}
	hidden={button.scan}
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
	{#if button.action === 'stop'}■{:else if button.kind === 'ready'}▶{/if}
	{button.label}
</button>
{#if asking}
	<RunConfirm refs={fates(flow.preview)?.deleted || []} onconfirm={confirmed} oncancel={() => (asking = false)} />
{/if}

<style>
	.run {
		min-width: 132px;
		padding: 3px 14px;
		white-space: nowrap;
	}
	.run.danger {
		border-color: var(--refuse);
	}
	.hint {
		border-color: var(--warn);
		color: var(--warn);
		background: var(--warn-soft);
		white-space: nowrap;
	}
</style>
