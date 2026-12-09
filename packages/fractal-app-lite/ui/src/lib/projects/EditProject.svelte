<script>
	// The title and the description of a project. Its name does not change: it is
	// the name of the dataset, and of its work folder.
	import { changeProject } from '../stores/actions.js';
	import { page } from '../stores/page.svelte.js';
	import Dialog from '../shell/Dialog.svelte';

	let { record, onclose } = $props();

	// The dialog opens with what the project has, and the user changes it.
	// svelte-ignore state_referenced_locally
	let title = $state(record.project?.title ?? record.name);
	// svelte-ignore state_referenced_locally
	let description = $state(record.project?.description ?? '');

	async function save() {
		const changed = await changeProject(record.name, { title: title.trim(), description });
		if (changed) onclose();
	}
</script>

<Dialog title="The project" {onclose} width={520} testid="edit-project">
	<label class="field">
		<span>title</span>
		<!-- svelte-ignore a11y_autofocus -->
		<input
			class="grow"
			autofocus
			bind:value={title}
			onkeydown={(event) => event.key === 'Enter' && title.trim() && save()}
			aria-label="the title of the project"
		/>
	</label>
	<label class="field top">
		<span>description</span>
		<textarea class="grow" rows="4" bind:value={description} aria-label="the description of the project"></textarea>
	</label>
	<div class="muted small">
		The dataset is <span class="mono">{record.name}</span>, in <span class="mono">{record.folder}</span>. The name
		and the folder do not change.
	</div>

	{#snippet footer()}
		<span class="grow"></span>
		<button onclick={onclose}>Cancel</button>
		<button class="primary" disabled={!title.trim() || Boolean(page.working)} onclick={save}>Save</button>
	{/snippet}
</Dialog>

<style>
	.field {
		display: flex;
		align-items: center;
		gap: 8px;
	}
	.field.top {
		align-items: flex-start;
	}
	.field > span {
		width: 80px;
		color: var(--muted);
		flex: none;
	}
	.field input {
		padding: 4px 8px;
	}
	textarea {
		font-family: inherit;
		font-size: inherit;
	}
</style>
