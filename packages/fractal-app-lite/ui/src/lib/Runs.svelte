<script>
	// The gate before a run, the runs of the dataset and the record of one run.
	import { app, run, stop, scan, showRun, jobLog, fail } from './app.svelte.js';

	let shown = $state({}); // the groups of the gate that are open
	let log = $state(null);
	let onlyFailed = $state(false);

	const preview = $derived(app.preview?.preview);
	const check = $derived(app.preview?.check || []);
	const active = $derived(app.runs.find((one) => one.state === 'active'));
	const GROUPS = [
		['deleted', 'refuse', 'deleted', 'The workflow no longer requires these nodes.'],
		['not_seen', 'refuse', 'not seen', 'They come from a node that the last probe did not return.'],
		['overwrite', 'warn', 'created again', 'The run deletes these nodes and creates them again.'],
		['maybe_overwrite', 'warn', 'maybe deleted', 'The answer waits for a step that is not closed.']
	];
	const total = (key) => (preview?.steps || []).reduce((sum, step) => sum + step[key], 0);
	const nothing = $derived(
		preview &&
			total('jobs') === 0 &&
			total('waiting') === 0 &&
			GROUPS.every(([group]) => preview[group].length === 0) &&
			!app.preview.clears
	);

	const time = (text) => (text ? new Date(text).toLocaleTimeString() : '');
	const seconds = (from, to) =>
		from && to ? `${((new Date(to) - new Date(from)) / 1000).toFixed(1)} s` : '';
	const tone = { complete: 'ok', incomplete: 'warn', stopped: 'refuse', active: 'accent', done: 'ok', failed: 'refuse', running: 'accent', submitted: '' };
	const jobs = $derived(
		(app.run?.jobs || []).filter((job) => !onlyFailed || job.state === 'failed')
	);

	async function readLog(job) {
		try {
			log = { job, text: await jobLog(job.job) };
		} catch (error) {
			fail(error);
		}
	}
</script>

<div class="layout">
	<div class="column">
		<section class="card gate">
			<div class="row">
				<h2>The next run</h2>
				<span class="grow"></span>
				{#if active}
					<span class="chip accent">run {active.number} is active</span>
					<button class="danger" onclick={() => stop(active.run)}>Stop</button>
				{:else}
					<button
						class="primary"
						disabled={Boolean(app.busy) || Boolean(app.working) || check.length > 0 || !preview}
						onclick={run}>{app.working === 'run' ? 'Starting…' : 'Run'}</button
					>
				{/if}
			</div>
			{#if app.preview?.error}
				<div class="notice">{app.preview.error}</div>
			{/if}
			{#each check as reason}
				<div class="notice warn small">
					{reason}
					{#if reason.includes('has not probed')}
						<button class="quiet" disabled={Boolean(app.busy) || Boolean(app.working)} onclick={() => scan()}
							>{app.working === 'scan' ? 'scanning…' : 'scan now'}</button
						>
					{/if}
				</div>
			{/each}
			{#if preview}
				{#if nothing && !check.length}
					<div class="notice ok">The dataset has what the workflow requires: a run changes nothing.</div>
				{/if}
				<table>
					<thead>
						<tr
							><th>step</th><th class="num">to run</th><th class="num">exist</th><th class="num"
								>waiting</th
							><th class="num">blocked</th><th class="num">refused</th><th>closed</th></tr
						>
					</thead>
					<tbody>
						{#each preview.steps as step}
							<tr>
								<td>{step.step}</td>
								<td class="num">{step.jobs || ''}</td>
								<td class="num">{step.exist || ''}</td>
								<td class="num">{step.waiting || ''}</td>
								<td class="num">{step.blocked || ''}</td>
								<td class="num">{step.refused || ''}</td>
								<td>{step.closed ? 'yes' : ''}</td>
							</tr>
						{/each}
					</tbody>
				</table>
				{#each GROUPS as [group, kind, label, about]}
					{#if preview[group].length}
						<div class="group">
							<button class="quiet" onclick={() => (shown[group] = !shown[group])}
								>{shown[group] ? '▾' : '▸'}</button
							>
							<span class="chip {kind}">{preview[group].length} nodes {label}</span>
							<span class="muted small">{about}</span>
							{#if shown[group]}
								<div class="mono refs">
									{#each preview[group].slice(0, 200) as ref}<div>{ref.path}{ref.id ? ` · ${ref.id}` : ''}</div>{/each}
									{#if preview[group].length > 200}<div>… and {preview[group].length - 200} more</div>{/if}
								</div>
							{/if}
						</div>
					{/if}
				{/each}
				{#if app.preview.clears}
					<div class="group">
						<span class="chip temp">{app.preview.clears} nodes cleared</span>
						<span class="muted small">Nodes of a temporary step whose data no later job needs.</span>
					</div>
				{/if}
				{#each [...preview.blocked.slice(0, 3).map((one) => ['blocked', one]), ...preview.refused.slice(0, 3).map((one) => ['refused', one])] as [kind, one]}
					<div class="muted small">
						{kind}: {one.step} on <span class="mono">{one.primary.path}{one.primary.id ? ` ${one.primary.id}` : ''}</span> — {one.text}
					</div>
				{/each}
			{/if}
		</section>

		<section class="card">
			<h2>Runs</h2>
			{#if app.runs.length === 0}
				<div class="muted">No run yet.</div>
			{:else}
				<table>
					<thead
						><tr><th>#</th><th>state</th><th>started</th><th class="num">time</th><th class="num">deleted</th><th class="num">done</th><th class="num">failed</th></tr></thead
					>
					<tbody>
						{#each app.runs as one}
							<tr class="pick" class:chosen={app.run?.run === one.run} onclick={() => showRun(one.run)}>
								<td>{one.number}</td>
								<td><span class="chip {tone[one.state]}">{one.state}</span></td>
								<td>{time(one.started)}</td>
								<td class="num">{seconds(one.started, one.ended)}</td>
								<td class="num">{one.deleted || ''}</td>
								<td class="num">{one.counts.reduce((sum, step) => sum + step.done, 0) || ''}</td>
								<td class="num">{one.counts.reduce((sum, step) => sum + step.failed, 0) || ''}</td>
							</tr>
						{/each}
					</tbody>
				</table>
			{/if}
		</section>

		{#if app.probes.length}
			<section class="card">
				<h2>Probes</h2>
				<table>
					<thead><tr><th>scan</th><th>state</th><th>ended</th><th class="num">new</th><th class="num">changed</th><th class="num">same</th><th class="num">not seen</th></tr></thead>
					<tbody>
						{#each app.probes.slice(0, 8) as probe}
							<tr>
								<td>{probe.scan.id}</td>
								<td><span class="chip {tone[probe.state]}" title={probe.error || ''}>{probe.state}</span></td>
								<td>{time(probe.ended)}</td>
								<td class="num">{probe.result?.new.length ?? ''}</td>
								<td class="num">{probe.result?.changed.length ?? ''}</td>
								<td class="num">{probe.result?.same ?? ''}</td>
								<td class="num">{probe.result?.not_seen.length ?? ''}</td>
							</tr>
							{#if probe.error}
								<tr><td colspan="7"><pre class="error">{probe.error}</pre></td></tr>
							{/if}
						{/each}
					</tbody>
				</table>
			</section>
		{/if}
	</div>

	<div class="column">
		{#if app.run}
			<section class="card">
				<div class="row">
					<h2>Run {app.run.number}</h2>
					<span class="chip {tone[app.run.state]}">{app.run.state}</span>
					<span class="muted small">{time(app.run.started)} {seconds(app.run.started, app.run.ended)}</span>
					<span class="grow"></span>
					{#if app.run.deleted}<span class="chip">{app.run.deleted} nodes deleted</span>{/if}
				</div>
				{#if app.run.error}<div class="notice small">{app.run.error}</div>{/if}
				<table>
					<thead>
						<tr
							><th>step</th><th class="num">done</th><th class="num">failed</th><th class="num" title="changesets that the apply refused">refused cs.</th><th class="num">exist</th><th class="num">waiting</th><th class="num">blocked</th><th class="num">refused</th><th>closed</th></tr
						>
					</thead>
					<tbody>
						{#each app.run.counts as step}
							<tr>
								<td>{step.step}</td>
								<td class="num">{step.done || ''}</td>
								<td class="num bad">{step.failed || ''}</td>
								<td class="num bad">{step.refused_changesets || ''}</td>
								<td class="num">{step.exist || ''}</td>
								<td class="num">{step.waiting || ''}</td>
								<td class="num">{step.blocked || ''}</td>
								<td class="num">{step.refused || ''}</td>
								<td>{step.closed ? 'yes' : ''}</td>
							</tr>
						{/each}
					</tbody>
				</table>
				{#if app.run.state === 'incomplete'}
					<div class="muted small">A second run of the same workflow can change the dataset: it creates the failed jobs again.</div>
				{/if}
			</section>
			<section class="card">
				<div class="row">
					<h2>Jobs</h2>
					<span class="muted small">{(app.run.jobs || []).length}</span>
					<span class="grow"></span>
					<label class="row small"><input type="checkbox" bind:checked={onlyFailed} />failed only</label>
				</div>
				<div class="jobs">
					<table>
						<thead><tr><th>step</th><th>primary node</th><th>state</th><th class="num">time</th><th></th></tr></thead>
						<tbody>
							{#each jobs.slice(0, 400) as job}
								<tr>
									<td>{job.step}</td>
									<td class="mono">{job.primary.path}{job.primary.id ? ` · ${job.primary.id}` : ''}</td>
									<td><span class="chip {tone[job.state]}">{job.state}</span></td>
									<td class="num">{seconds(job.started, job.ended)}</td>
									<td><button class="quiet" onclick={() => readLog(job)}>log</button></td>
								</tr>
								{#if job.error}
									<tr><td colspan="5"><pre class="error">{job.error.split('\n').at(-1)}</pre></td></tr>
								{/if}
							{/each}
						</tbody>
					</table>
				</div>
			</section>
			{#if log}
				<section class="card">
					<div class="row">
						<h2>Log</h2>
						<span class="muted small">{log.job.step} · {log.job.primary.path}</span>
						<span class="grow"></span>
						<button class="quiet" onclick={() => (log = null)}>close</button>
					</div>
					<pre class="log">{log.text || 'The task printed nothing.'}</pre>
				</section>
			{/if}
		{:else}
			<section class="card muted">Select a run to read its record.</section>
		{/if}
	</div>
</div>

<style>
	.layout {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
		gap: 16px;
		align-items: start;
	}
	.column {
		display: flex;
		flex-direction: column;
		gap: 10px;
		min-width: 0;
	}
	.card {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	.group {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
	}
	.refs {
		flex-basis: 100%;
		max-height: 180px;
		overflow: auto;
		padding-left: 24px;
		color: var(--muted);
	}
	.pick {
		cursor: pointer;
	}
	.pick:hover td {
		background: var(--page);
	}
	.pick.chosen td {
		background: var(--accent-soft);
	}
	.jobs {
		max-height: 420px;
		overflow: auto;
	}
	.error {
		color: var(--refuse);
	}
	.bad {
		color: var(--refuse);
	}
	.log {
		max-height: 320px;
		overflow: auto;
		background: var(--page);
		border-radius: 6px;
		padding: 8px;
	}
</style>
