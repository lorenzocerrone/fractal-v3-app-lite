<script>
	// The demo projects that the server offers (`GET /api/demos`), each with what it
	// is and a button that creates it: its raw data, its task packages and its
	// workflow, in the folder of the application.
	import { api } from '../api.js';
	import { createDemo } from '../stores/actions.js';
	import { page, fail } from '../stores/page.svelte.js';

	let { oncreated } = $props();

	let demos = $state(null);
	let creating = $state(null); // the id of the demo that is being created

	$effect(() => {
		api.get('/demos').then((found) => (demos = found), fail);
	});

	async function create(id) {
		creating = id;
		try {
			const record = await createDemo(id);
			if (record) oncreated(record);
		} finally {
			creating = null;
		}
	}
</script>

<div class="demos" data-testid="demo-projects">
	{#if demos === null}
		<div class="muted">Loading…</div>
	{:else}
		{#each demos as demo (demo.id)}
			<div class="demo" data-testid="demo-{demo.id}">
				<div class="text">
					<div class="title">{demo.title}</div>
					<div class="muted small">{demo.description}</div>
				</div>
				<button
					class={demo === demos[0] ? 'primary' : ''}
					disabled={Boolean(page.working)}
					aria-label="Create {demo.title}"
					title="Uses the task packages {demo.packages.join(' and ')}"
					onclick={() => create(demo.id)}>{creating === demo.id ? 'Creating…' : 'Create'}</button
				>
			</div>
		{/each}
	{/if}
</div>

<style>
	.demos {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	.demo {
		display: flex;
		align-items: center;
		gap: 12px;
	}
	.text {
		flex: 1;
	}
	.title {
		font-weight: 600;
	}
	button {
		flex: none;
	}
</style>
