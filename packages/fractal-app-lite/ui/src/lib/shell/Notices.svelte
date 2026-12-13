<script>
	// What the user must see on any page: a run of the project on the page that
	// stopped with an error, and the last error of a request.
	import { set } from '$lib/stores/layout.svelte.js';
	import { page } from '$lib/stores/page.svelte.js';
	import { history, failure } from '$lib/stores/runs.svelte.js';
	import { select } from '$lib/stores/selection.svelte.js';
	import { NOTICES } from '$lib/words.js';

	const lastRun = $derived(history.runs[0]);
	// The notice of a failed run stays until the user closes it or a new run starts.
	let closed = $state(null);
	const failed = $derived(lastRun?.error && closed !== lastRun.run ? lastRun : null);

	function openFailed() {
		set('drawerTab', 'run');
		set('drawerOpen', true);
		select({ run: failed.run, job: null }, { link: true });
	}
</script>

{#if failed || page.error}
	<div class="notices">
		{#if failed}
			<div class="notice row" data-testid="run-failed">
				<span class="grow"
					><b>{failure(failed)}</b> {NOTICES.inRun(failed.number)}:
					<span class="mono small">{failed.error.split('\n').at(-1)}</span></span
				>
				<button class="quiet" data-testid="open-failed-run" onclick={openFailed}>{NOTICES.openRun}</button>
				<button class="quiet" aria-label={NOTICES.dismiss} title={NOTICES.dismiss} onclick={() => (closed = failed.run)}>×</button>
			</div>
		{/if}
		{#if page.error}
			<div class="notice row" data-testid="error">
				<span class="grow">{page.error}</span>
				<button class="quiet" aria-label={NOTICES.dismiss} title={NOTICES.dismiss} onclick={() => (page.error = null)}>×</button>
			</div>
		{/if}
	</div>
{/if}

<style>
	.notices {
		display: flex;
		flex-direction: column;
		gap: 6px;
		padding: 8px 16px 0;
		flex: none;
	}
</style>
