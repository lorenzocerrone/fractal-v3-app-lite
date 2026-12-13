<script>
	// The log of one job: what its task printed. While the job runs, the panel
	// follows the end of the log.
	import { RUN_EXTRA } from '../words.js';
	import { untrack } from 'svelte';
	import { fail } from '../stores/page.svelte.js';
	import { nodeKey } from '../stores/query.js';
	import { history, jobLog, logPart, ended } from '../stores/runs.svelte.js';
	import { selection, select } from '../stores/selection.svelte.js';
	import { TONE, seconds, where } from './words.js';
	import { RUNS } from '../words.js';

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

<div class="logs">
	{#if !id}
		<div class="muted">No job is selected. A job of a run, or the run of a node, shows its log here.</div>
	{:else}
		<div class="row head">
			{#if job}
				<button class="link" title="show the step in the editor" onclick={() => select({ step: job.step }, { link: true })}
					>{job.step}</button
				>
				<span class="muted">on</span>
				<button class="link mono" title="show the node in the dataset" onclick={() => select({ node: nodeKey(job.primary) }, { link: true })}
					>{where(job.primary)}</button
				>
				<span class="chip {TONE[job.state]}">{job.state}</span>
				<span class="muted small">{seconds(job.started, job.ended)}</span>
			{:else}
				<span class="muted mono">{RUN_EXTRA.job(id.slice(0, 13))}</span>
			{/if}
			{#if following}<span class="chip accent" data-testid="log-following">{RUNS.following}</span>{/if}
			<span class="grow"></span>
			{#if log?.start > 0}<button class="quiet" onclick={readAll}>{RUNS.loadAll}</button>{/if}
			<button class="quiet" title={RUNS.closeTitle} onclick={() => select({ job: null })}>{RUNS.close}</button>
		</div>
		{#if job?.error}<pre class="error">{job.error}</pre>{/if}
		{#if log?.missing}
			<div class="muted">The log of this job cannot be read: {log.missing}</div>
		{:else if log}
			{#if log.start > 0}<div class="muted small">… the first {log.start} bytes are not shown.</div>{/if}
			<pre class="log" data-testid="log" bind:this={box}>{log.text || (following ? '' : 'The task printed nothing.')}</pre>
			{#if log.harness}<pre class="log error">{log.harness}</pre>{/if}
		{:else}
			<span class="muted">…</span>
		{/if}
	{/if}
</div>

<style>
	.logs {
		display: flex;
		flex-direction: column;
		gap: 8px;
		height: 100%;
		min-height: 0;
	}
	.head {
		flex: none;
	}
	.log {
		flex: 1;
		min-height: 60px;
		overflow: auto;
		background: var(--card);
		border: 1px solid var(--line);
		border-radius: 6px;
		padding: 8px;
		margin: 0;
	}
	.log.error {
		flex: none;
		max-height: 30%;
	}
	.error {
		color: var(--refuse);
	}
	.link {
		border: none;
		background: none;
		padding: 0;
		color: var(--accent);
		cursor: pointer;
	}
	.link:hover {
		text-decoration: underline;
	}
</style>
