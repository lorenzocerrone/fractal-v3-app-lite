<script>
	// The shell of every page: the bar, the notices, and the page below them. The
	// window of the viewer is the one page with no shell: it shows one node.
	import '../app.css';
	import { onMount } from 'svelte';
	import { page as route } from '$app/state';
	import { watch } from '$lib/stores/activity.svelte.js';
	import { start } from '$lib/stores/live.js';
	import TopBar from '$lib/shell/TopBar.svelte';
	import Notices from '$lib/shell/Notices.svelte';

	let { children } = $props();

	const bare = $derived(Boolean(route.route.id?.startsWith('/view/')));

	onMount(() => {
		if (bare) return;
		start();
		return watch();
	});
</script>

{#if bare}
	{@render children()}
{:else}
	<div class="app">
		<TopBar />
		<Notices />
		<main>{@render children()}</main>
	</div>
{/if}

<style>
	/* The page is as high as the window. The workspace of a project fills it, and
	   its panes scroll; every other page scrolls below the bar. */
	.app {
		display: flex;
		flex-direction: column;
		height: 100dvh;
	}
	main {
		flex: 1;
		min-height: 0;
		overflow: auto;
		display: flex;
		flex-direction: column;
	}
</style>
