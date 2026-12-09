<script>
	// Undo and redo of the draft, and the workflow as a file: export the JSON of the
	// specification, import one after a check by the server.
	import { api } from './api.js';
	import { page, path, fail } from './stores/page.svelte.js';
	import { flow, undo, redo, replace } from './stores/workflow.svelte.js';

	// What comes first in the bar: the caller puts its own buttons there.
	let { children = null } = $props();

	let picker;
	let importing = $state(null); // { name, workflow, check, error }

	function exportFile() {
		const text = JSON.stringify($state.snapshot(flow.draft), null, 2);
		const link = document.createElement('a');
		link.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
		link.download = `${page.name}-workflow.json`;
		link.click();
		URL.revokeObjectURL(link.href);
	}

	async function read(event) {
		const file = event.target.files?.[0];
		event.target.value = '';
		if (!file) return;
		let workflow;
		try {
			workflow = JSON.parse(await file.text());
		} catch (error) {
			importing = { name: file.name, workflow: null, check: [], error: `not JSON: ${error.message}` };
			return;
		}
		try {
			const answer = await api.post(path('/preview'), { workflow });
			importing = { name: file.name, workflow, check: answer.check || [], error: answer.error || null };
		} catch (error) {
			fail(error);
		}
	}

	function use() {
		replace(importing.workflow);
		importing = null;
	}
</script>

<div class="row bar">
	{@render children?.()}
	<span class="grow"></span>
	<button class="quiet" disabled={!flow.undo} onclick={undo} title="undo (Ctrl or ⌘ Z)">↶ undo</button>
	<button class="quiet" disabled={!flow.redo} onclick={redo} title="redo (Ctrl or ⌘ Shift Z)">↷ redo</button>
	<span class="gap"></span>
	<button class="quiet" onclick={exportFile}>export</button>
	<button class="quiet" onclick={() => picker.click()}>import…</button>
	<input
		type="file"
		accept="application/json,.json"
		bind:this={picker}
		onchange={read}
		hidden
		data-testid="import-file"
	/>
</div>
{#if importing}
	<section class="card" data-testid="import">
		<div class="row">
			<h3>Import {importing.name}</h3>
			<span class="grow"></span>
			<button class="quiet" onclick={() => (importing = null)}>cancel</button>
		</div>
		{#if importing.error}
			<div class="notice small">{importing.error}</div>
		{:else}
			{#each importing.check as reason}<div class="notice warn small">{reason}</div>{/each}
			{#if !importing.check.length}<div class="notice ok small">The workflow is ready for a run.</div>{/if}
		{/if}
		{#if importing.workflow}
			<div class="row">
				<span class="muted small"
					>{(importing.workflow.steps || []).length} steps. It takes the place of the workflow, and undo brings
					it back.</span
				>
				<span class="grow"></span>
				<button class="primary" onclick={use}>Use it</button>
			</div>
		{/if}
	</section>
{/if}

<style>
	.bar {
		gap: 4px;
	}
	.gap {
		width: 8px;
	}
</style>
