<script>
	// The demo projects that the server offers (`GET /api/demos`), each with what it
	// is and a button that creates it: its raw data, its task packages and its
	// workflow, in the folder of the application. A project whose task packages are
	// not installed says which, and its button is off.
	import { api } from '../api.js';
	import { createDemo } from '../stores/actions.js';
	import { page } from '../stores/page.svelte.js';
	import { DEMOS } from '../words.js';

	let { oncreated } = $props();

	let demos = $state(null);
	let failed = $state(false);
	let creating = $state(null); // the id of the demo that is being created

	$effect(() => {
		api.get('/demos').then(
			(found) => (demos = found),
			() => (failed = true)
		);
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
	{#if failed}
		<div class="notice warn small">{DEMOS.failed}</div>
	{:else if demos === null}
		<div class="muted">{DEMOS.loading}</div>
	{:else}
		{#each demos as demo, index (demo.id)}
			{@const absent = demo.missing ?? []}
			<div class="demo" data-testid="demo-{demo.id}" data-missing={absent.length ? absent.join(' ') : null}>
				<div class="text">
					<div class="title">{demo.title}</div>
					<div class="muted small">{demo.description}</div>
					{#if absent.length}<div class="notice warn small">{DEMOS.missing(absent)}</div>{/if}
				</div>
				<button
					class={index === 0 ? 'primary' : ''}
					disabled={Boolean(page.working) || absent.length > 0}
					aria-label={DEMOS.createLabel(demo.title)}
					title={absent.length ? DEMOS.missing(absent) : DEMOS.uses(demo.packages)}
					onclick={() => create(demo.id)}>{creating === demo.id ? DEMOS.creating : DEMOS.create}</button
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
	.notice {
		margin-top: 4px;
	}
	button {
		flex: none;
	}
</style>
