<script>
	// The entries of `from`: where a selection takes its nodes. Each entry is a token
	// with its × , and the last token adds one.
	import { taskOf } from './stores/catalog.svelte.js';
	import { flow, edited } from './stores/workflow.svelte.js';
	import { entryText } from './workspace/bindings.js';

	// `before`: the number of steps that come earlier. `only`: 'step' for the entries
	// of a source, which are outputs of steps.
	let { entries, before, only = null } = $props();

	const label = (entry) => entryText(entry, flow.draft.steps);

	const options = $derived.by(() => {
		const found = [];
		for (const scan of flow.draft.scans || []) {
			const task = taskOf(scan.task, 'scan_tasks');
			for (const output of Object.keys(task?.outputs || {})) {
				found.push({ scan: scan.id, output });
			}
			found.push({ scan: scan.id });
		}
		for (const step of flow.draft.steps.slice(0, before)) {
			const task = taskOf(step.task);
			for (const output of Object.keys(task?.outputs || {})) {
				found.push({ step: step.id, output });
			}
			found.push({ step: step.id });
		}
		for (const source of Object.keys(flow.draft.sources || {})) found.push({ source });
		found.push({ dataset: true });
		const have = new Set(entries.map((entry) => JSON.stringify(entry)));
		return found.filter(
			(entry) => !have.has(JSON.stringify(entry)) && (only === null || only in entry)
		);
	});

	function add(event) {
		const index = Number(event.target.value);
		event.target.value = '';
		if (Number.isNaN(index) || !options[index]) return;
		entries.push(options[index]);
		edited();
	}

	function remove(index) {
		entries.splice(index, 1);
		edited();
	}
</script>

<span class="row entries">
	{#each entries as entry, index}
		<span class="chip accent token" data-testid="entry"
			>{label(entry)}<button class="quiet x" onclick={() => remove(index)} title="remove" aria-label="remove {label(entry)}"
				>×</button
			></span
		>
	{/each}
	<select onchange={add} class="add" aria-label="add an entry">
		<option value="">{entries.length ? '+' : 'choose…'}</option>
		{#each options as option, index}
			<option value={index}>{label(option)}</option>
		{/each}
	</select>
</span>

<style>
	.entries {
		gap: 4px;
	}
	.token {
		font-size: var(--text-sm);
		font-weight: var(--weight-medium);
		padding-right: 2px;
	}
	.x {
		padding: 0 3px;
		line-height: 1;
		color: inherit;
	}
	.add {
		border-style: dashed;
		color: var(--muted);
		max-width: 90px;
	}
</style>
