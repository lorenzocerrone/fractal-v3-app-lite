<script>
	// What runs now in every project, and the last runs: on the bar of every page, so
	// a run of one project is in view while the user works on another.
	import { activity, activeRuns } from '$lib/stores/activity.svelte.js';
	import { ago } from '$lib/projects/project.js';
	import { ACTIVITY, TONE } from '$lib/words.js';

	let open = $state(false);
	let root;

	const active = $derived(activeRuns());
	const ended = $derived(activity.runs.filter((one) => one.state !== 'active'));
	const count = $derived(active.length + activity.busy.length);
	const href = (one) => `/projects/${encodeURIComponent(one.dataset)}?run=${one.run}`;
	const words = (one) => (one.error_kind ? 'failed' : one.state);

	function outside(event) {
		if (open && !root.contains(event.target)) open = false;
	}
</script>

<svelte:window onclick={outside} onkeydown={(event) => event.key === 'Escape' && (open = false)} />

<div class="activity" bind:this={root}>
	<button class="toggle" class:busy={count > 0} aria-expanded={open} data-testid="activity" onclick={() => (open = !open)}>
		<span class="dot" class:on={count > 0}></span>
		{count ? ACTIVITY.running(count) : ACTIVITY.label}
	</button>
	{#if open}
		<div class="panel card" data-testid="activity-panel">
			<div class="cap">{ACTIVITY.now}</div>
			{#each active as one (one.run)}
				<a class="line" href={href(one)} onclick={() => (open = false)}>
					<span class="chip accent">{ACTIVITY.run(one.number)}</span>
					<span class="title">{one.title}</span>
					<span class="grow"></span>
					<span class="muted small">{ACTIVITY.done(one.done, one.failed)}</span>
				</a>
			{/each}
			{#each activity.busy as one (one.dataset)}
				<a class="line" href="/projects/{encodeURIComponent(one.dataset)}" onclick={() => (open = false)}>
					<span class="chip accent">{one.what}</span>
					<span class="title">{one.title}</span>
				</a>
			{/each}
			{#if !count}<div class="muted small" data-testid="activity-idle">{ACTIVITY.nothing}</div>{/if}

			<div class="cap part">{ACTIVITY.recent}</div>
			{#each ended as one (one.run)}
				<a class="line" href={href(one)} onclick={() => (open = false)}>
					<span class="chip {one.error_kind ? 'refuse' : TONE[one.state]}" data-state={words(one)}
						>{ACTIVITY.run(one.number)} · {words(one)}</span
					>
					<span class="title">{one.title}</span>
					<span class="grow"></span>
					<span class="muted small">{ago(one.ended || one.started)}</span>
				</a>
			{:else}
				<div class="muted small">{ACTIVITY.noRun}</div>
			{/each}
		</div>
	{/if}
</div>

<style>
	.activity {
		position: relative;
	}
	.toggle {
		display: flex;
		align-items: center;
		gap: 6px;
		border-color: transparent;
		background: none;
		color: var(--muted);
	}
	.toggle.busy {
		color: var(--accent);
	}
	.dot {
		width: 8px;
		height: 8px;
		border-radius: 50%;
		border: 1.5px solid var(--muted);
	}
	.dot.on {
		background: var(--accent);
		border-color: var(--accent);
		animation: pulse 1.4s ease-in-out infinite;
	}
	@keyframes pulse {
		50% {
			opacity: 0.35;
		}
	}
	.panel {
		position: absolute;
		right: 0;
		top: calc(100% + 6px);
		width: 380px;
		max-height: 70vh;
		overflow: auto;
		z-index: 20;
		display: flex;
		flex-direction: column;
		gap: 4px;
		box-shadow: 0 8px 28px rgb(0 0 0 / 14%);
	}
	.part {
		margin-top: 8px;
	}
	.line {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 3px 4px;
		border-radius: 6px;
		color: var(--ink);
		text-decoration: none;
	}
	.line:hover {
		background: var(--accent-soft);
	}
	.title {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
</style>
