<script>
	// The shell of every page: the bar, the notices, and the page below them.
	import '../app.css';
	import { onMount } from 'svelte';
	import { start } from '$lib/stores/live.js';
	import TopBar from '$lib/shell/TopBar.svelte';
	import Notices from '$lib/shell/Notices.svelte';

	let { children } = $props();

	onMount(start);
</script>

<div class="app">
	<TopBar />
	<Notices />
	<main>{@render children()}</main>
</div>

<style>
	.app {
		display: flex;
		flex-direction: column;
		min-height: 100dvh;
	}
	main {
		flex: 1;
		min-height: 0;
		display: flex;
		flex-direction: column;
	}
</style>
