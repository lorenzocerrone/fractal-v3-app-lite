<script>
	// One scan of the workflow, in one scroll: its parameters, its last probe, the
	// nodes that it returned, and what the task package says about it.
	import { scan as startScan } from '../stores/actions.js';
	import { taskOf } from '../stores/catalog.svelte.js';
	import { data } from '../stores/data.svelte.js';
	import { look } from '../stores/lens.svelte.js';
	import { page } from '../stores/page.svelte.js';
	import { select } from '../stores/selection.svelte.js';
	import { flow, edited } from '../stores/workflow.svelte.js';
	import RenameId from '../RenameId.svelte';
	import ParameterForm from '../ParameterForm.svelte';
	import TaskDoc from '../tasks/TaskDoc.svelte';
	import { address } from '../tasks/packages.js';
	import Section from './Section.svelte';
	import { SCAN } from '../words.js';

	let { scan, index } = $props();

	const task = $derived(taskOf(scan.task, 'scan_tasks'));
	const probe = $derived(data.probes.find((one) => one.scan.id === scan.id));
	const notProbed = $derived(
		(flow.preview?.check || []).some((reason) => reason.startsWith(`the scan ${scan.id} has not probed`))
	);
	const time = (text) => (text ? new Date(text).toLocaleString() : '');

	// The nodes of the scan, by output.
	const made = $derived.by(() => {
		const count = {};
		for (const node of data.nodes) {
			if (node.owner === scan.id) count[node.output ?? ''] = (count[node.output ?? ''] || 0) + 1;
		}
		return Object.entries(count);
	});
	const total = $derived(made.reduce((sum, [, count]) => sum + count, 0));
	const values = $derived(Object.keys(scan.parameters || {}).length);

	function remove() {
		flow.draft.scans.splice(index, 1);
		edited();
		select({ step: null }, { replace: true });
	}
</script>

<section class="scan" data-testid="scan-editor">
	<div class="row head">
		<span class="mark" title="a scan">⟳</span>
		<h3>{scan.id}</h3>
		<span class="chip offer">scan</span>
		<span class="chip mono">{scan.task.name}</span>
		<span class="grow"></span>
		{#if notProbed}
			<span class="chip {SCAN.unscanned.tone}" data-state="unscanned" title={SCAN.unscanned.title}>{SCAN.unscanned.label}</span>
		{:else}
			<span class="chip {SCAN.scanned.tone}" data-state="scanned" title={SCAN.scanned.title}>{SCAN.scanned.label}</span>
		{/if}
		<button class="primary" disabled={Boolean(page.busy) || Boolean(page.working)} onclick={() => startScan([scan.id])}
			>{page.working === 'scan' ? 'Scanning…' : 'Scan'}</button
		>
	</div>
	<div class="row meta">
		<RenameId kind="scan" id={scan.id} onrenamed={(id) => select({ step: id }, { replace: true })} />
		<span class="grow"></span>
		<button class="quiet danger" onclick={remove}>remove</button>
	</div>
	<p class="muted small about">
		A scan reads a source outside the dataset and returns the nodes to start from. It runs when you ask: a run
		never starts it.
	</p>
	{#if task}
		<Section name="parameters" title="parameters" summary={values ? `${values} given` : 'the defaults'}>
			<ParameterForm schema={task.parameters} values={scan.parameters} />
		</Section>
		<Section
			name="probe"
			title="the last probe"
			summary={probe ? `${probe.state}${probe.ended ? ` · ${time(probe.ended)}` : ''}` : 'none yet'}
		>
			{#if !probe}
				<span class="muted small">{SCAN.unscanned.label} yet: "Scan" reads the source.</span>
			{:else}
				{#if probe.result}
					<div class="row counts" data-testid="probe-result">
						<span class="chip accent">{probe.result.new.length} new</span>
						<span class="chip warn">{probe.result.changed.length} changed</span>
						<span class="chip">{probe.result.same} same</span>
						<span class="chip {probe.result.not_seen.length ? 'refuse' : ''}">{probe.result.not_seen.length} not seen</span>
					</div>
					{#if probe.result.not_seen.length}
						<div class="muted small">
							A node that the probe did not see is deleted by the next run, with what was made from it.
						</div>
					{/if}
				{/if}
				{#if probe.error}<pre class="error">{probe.error}</pre>{/if}
				{#if notProbed && probe.state === 'done'}
					<div class="muted small">The scan changed after this probe: scan again.</div>
				{/if}
			{/if}
		</Section>
		<Section name="outputs" title="outputs" summary="{total} nodes">
			{#if made.length === 0}
				<span class="muted small">The dataset has no node of this scan.</span>
			{/if}
			<div class="row">
				{#each made as [output, count]}
					<button class="chip pick" onclick={() => look('out')} title="show in the dataset"
						>{count} {output || 'nodes'}</button
					>
				{/each}
			</div>
		</Section>
		<Section name="docs" title="docs" summary="{scan.task.package} {scan.task.version}" folded>
			<TaskDoc {task} reference={scan.task} link />
		</Section>
	{:else}
		<div class="notice">
			No registered manifest has the scan task {scan.task.package}
			{scan.task.name}
			{scan.task.version}. Register its package in
			<a href={address(scan.task.package, scan.task.version)}>Tasks</a>.
		</div>
	{/if}
</section>

<style>
	.scan {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	.mark {
		flex: none;
		width: 20px;
		height: 20px;
		border-radius: 50%;
		background: var(--offer-soft);
		color: var(--offer);
		font-size: 12px;
		display: flex;
		align-items: center;
		justify-content: center;
	}
	.meta {
		gap: 12px;
	}
	.about {
		margin: 0;
	}
	.counts {
		gap: 6px;
	}
	.pick {
		cursor: pointer;
	}
</style>
