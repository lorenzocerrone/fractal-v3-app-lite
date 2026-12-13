<script>
	// The log of one job: what its task printed, and its step and its node. While the
	// job runs, the panel follows the end of the log.
	import { RUN_EXTRA } from '../words.js';
	import { untrack } from 'svelte';
	import { fail } from '../stores/page.svelte.js';
	import { nodeKey } from '../stores/query.js';
	import { history, jobLog, logPart, ended } from '../stores/runs.svelte.js';
	import { selection, select } from '../stores/selection.svelte.js';
	import { flow } from '../stores/workflow.svelte.js';
	import { stepColourOf } from '../ui/index.js';
	import { TONE, seconds, where } from './words.js';
	import { RUNS, RUN_VIEW } from '../words.js';

	const KEEP = 256 * 1024; // characters of a log that the panel keeps
	let log = $state(null); // { id, text, start, end, size, harness }
	let box = $state(null);

	const id = $derived(selection.job);
	const job = $derived((history.run?.jobs || []).find((one) => one.job === id) ?? null);
	const following = $derived(Boolean(log && job && !ended(job)));

	async function read(wanted) {
		try {
			const part = await logPart(wanted);
			if (selection.job === wanted) log = { id: wanted, ...part };
		} catch (error) {
			if (selection.job === wanted) log = { id: wanted, text: '', start: 0, end: 0, size: 0, harness: '', missing: error.message };
		}
	}

	async function readAll() {
		try {
			const wanted = log.id;
			const text = await jobLog(wanted);
			if (log?.id === wanted) log = { ...log, text, start: 0, harness: '' };
		} catch (error) {
			fail(error);
		}
	}

	async function follow() {
		if (!log || log.missing) return;
		const wanted = log.id;
		const part = await logPart(wanted, log.end);
		if (log?.id !== wanted) return;
		let text = log.text + part.text;
		let start = log.start;
		if (text.length > KEEP) {
			start += text.length - KEEP;
			text = text.slice(-KEEP);
		}
		const atEnd = box ? box.scrollHeight - box.scrollTop - box.clientHeight < 24 : true;
		log = { ...log, text, start, end: part.end, size: part.size, harness: part.harness };
		if (atEnd && part.text) requestAnimationFrame(() => box && (box.scrollTop = box.scrollHeight));
	}

	// Another job: its log from the end.
	$effect(() => {
		const wanted = id;
		untrack(() => {
			log = null;
			if (wanted) read(wanted);
		});
	});

	// The effect depends on the job of the panel and on whether it runs, and not on
	// the text: a read changes the text. When the job ends, one more read gives the
	// last lines.
	const logId = $derived(log?.id ?? null);
	$effect(() => {
		if (logId === null) return;
		if (!following) {
			untrack(() => follow().catch(fail));
			return;
		}
		const timer = setInterval(() => follow().catch(fail), 1000);
		return () => clearInterval(timer);
	});
</script>

<section class="logs" data-testid="log-panel">
	<div class="row head">
		<h3>{RUNS.log}</h3>
		{#if following}<span class="chip accent" data-testid="log-following">{RUNS.following}</span>{/if}
		<span class="grow"></span>
		{#if job}
			<span class="small"
				><span class="state {TONE[job.state]}" data-state={job.state}>{job.state}</span>{#if job.ended}{' · '}{seconds(job.started, job.ended)}{/if}</span
			>
		{/if}
		{#if log?.start > 0}<button class="quiet" onclick={readAll}>{RUNS.loadAll}</button>{/if}
		{#if id}<button class="quiet" title={RUNS.closeTitle} onclick={() => select({ job: null })}>{RUNS.close}</button>{/if}
	</div>
	<div class="body">
		{#if !id}
			<div class="muted">No job is selected. A job of a run, or the run of a node, shows its log here.</div>
		{:else}
			{#if job?.error}<pre class="error">{job.error}</pre>{/if}
			{#if log?.missing}
				<div class="muted">The log of this job cannot be read: {log.missing}</div>
			{:else if log}
				{#if log.start > 0}<div class="muted small">… the first {log.start} bytes are not shown.</div>{/if}
				<pre class="log" data-testid="log" bind:this={box}>{log.text || (following ? '' : 'The task printed nothing.')}</pre>
				{#if log.harness}<pre class="log harness">{log.harness}</pre>{/if}
			{:else}
				<span class="muted">…</span>
			{/if}
			{#if job}
				<div class="row of">
					<span class="step" style:--step={stepColourOf(flow.draft, job.step)}><span class="square" aria-hidden="true"></span>{job.step}</span>
					<span class="mono small">{where(job.primary)}</span>
				</div>
				<div class="row">
					<button title="show the step in the editor" onclick={() => select({ step: job.step }, { link: true })}>{RUN_VIEW.openStep}</button>
					<button title="show the node in the dataset" onclick={() => select({ node: nodeKey(job.primary) }, { link: true })}
						>{RUN_VIEW.showInput}</button
					>
				</div>
			{:else}
				<span class="muted mono">{RUN_EXTRA.job(id.slice(0, 13))}</span>
			{/if}
		{/if}
	</div>
</section>

<style>
	.logs {
		display: flex;
		flex-direction: column;
		min-width: 0;
		border: 1px solid var(--line);
		border-radius: var(--radius);
		background: var(--card);
	}
	.head {
		flex: none;
		flex-wrap: nowrap;
		gap: 10px;
		height: 36px;
		padding: 0 14px;
		border-bottom: 1px solid var(--line);
	}
	.head h3 {
		font-weight: var(--weight-title);
	}
	.body {
		display: flex;
		flex-direction: column;
		gap: 8px;
		min-height: 0;
		padding: 12px 14px;
	}
	/* The log on the dark of the ink, as T4 draws it. */
	.log {
		min-height: 60px;
		max-height: 360px;
		overflow: auto;
		background: var(--ink);
		color: var(--line);
		border-radius: var(--radius);
		padding: 10px 12px;
		margin: 0;
		font-size: var(--text-sm);
		white-space: pre-wrap;
	}
	.log.harness {
		max-height: 160px;
		color: var(--refuse-soft);
	}
	.error {
		margin: 0;
		color: var(--refuse);
		white-space: pre-wrap;
	}
	.state {
		font-weight: var(--weight-bold);
		color: var(--muted);
	}
	.state.ok {
		color: var(--state-exists);
	}
	.state.refuse {
		color: var(--state-failed);
	}
	.of {
		gap: 10px;
	}
	.step {
		font-weight: var(--weight-bold);
		white-space: nowrap;
	}
	.square {
		display: inline-block;
		width: 9px;
		height: 9px;
		margin-right: 7px;
		border-radius: 2px;
		background: var(--step);
	}
</style>
