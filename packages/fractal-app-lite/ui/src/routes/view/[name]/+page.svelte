<script>
	// A node of a dataset in vizarr, in a window of its own. The application opens no
	// file of a dataset: this page asks it where the files are, which starts a
	// read-only server of them through the runner, and gives the address of the node
	// to vizarr. vizarr is a page that the application serves beside its own.
	import { untrack } from 'svelte';
	import { page as route } from '$app/state';
	import { api } from '$lib/api.js';
	import { vizarrAddress } from '$lib/viewer/window.js';

	const KEEP = 4 * 60_000; // the server of the files ends after 15 minutes with no request

	const dataset = $derived(route.params.name);
	const path = $derived(route.url.searchParams.get('node'));
	const labels = $derived(route.url.searchParams.get('labels'));

	let source = $state(null); // the address of the node on the server of the files
	let error = $state(null);
	let missing = $state(false); // the application has no vizarr to serve
	let round = $state(0); // a new number loads the viewer again
	let asked = 0;

	async function read(name, node) {
		const mine = ++asked;
		error = null;
		try {
			// The build of vizarr leaves a small file beside its page.
			const built = await fetch('/vizarr/BUILD.json', { cache: 'no-store' });
			if (mine !== asked) return;
			missing = !built.ok;
			if (missing) return;
			const answer = await api.post(`/datasets/${encodeURIComponent(name)}/files`, { path: node });
			if (mine !== asked) return;
			source = answer.node;
			round++;
		} catch (reason) {
			if (mine !== asked) return;
			source = null;
			error = reason?.message || String(reason);
		}
	}

	const again = () => read(dataset, path);

	$effect(() => {
		const [name, node] = [dataset, path];
		if (!node) error = 'The address names no node.';
		else untrack(() => read(name, node));
	});

	// The window keeps the server of the files alive while it is open. When the
	// server is gone, after a sleep of the machine or a new start of the
	// application, the page asks for it again and the viewer loads again.
	$effect(() => {
		const address = source;
		if (!address) return;
		const alive = () => fetch(`${address}/zarr.json`, { method: 'HEAD', cache: 'no-store' }).catch(again);
		const seen = () => document.visibilityState === 'visible' && alive();
		const timer = setInterval(alive, KEEP);
		document.addEventListener('visibilitychange', seen);
		return () => {
			clearInterval(timer);
			document.removeEventListener('visibilitychange', seen);
		};
	});
</script>

<svelte:head><title>{path ?? 'viewer'} · {dataset}</title></svelte:head>

<div class="window">
	<header class="row small">
		<span class="mono node" data-testid="view-node" title={path}><bdi dir="ltr">{path}</bdi></span>
		{#if labels}<span class="chip" data-testid="view-label">label {labels}</span>{/if}
		<span class="muted">{dataset}</span>
		<span class="grow"></span>
		<span class="muted hint">drag to move · wheel to zoom</span>
		<button class="quiet" title="ask where the files are again, and load the viewer again" onclick={again}>↻ load again</button>
	</header>
	{#if missing}
		<section class="words" data-testid="view-missing">
			<h3>The viewer is not built</h3>
			<p>
				The viewer of the page is vizarr, built from its source. In a terminal, in the folder of the application:
			</p>
			<pre>pixi run -e app build-vizarr</pre>
			<p class="muted">It needs the network one time. Then "load again". "Open in napari" needs none of this.</p>
		</section>
	{:else if error}
		<section class="words" data-testid="view-error">
			<h3>The viewer cannot open this node</h3>
			<p>{error}</p>
		</section>
	{:else if source}
		{#key round}
			<iframe title="vizarr, on {path}" data-testid="vizarr" src={vizarrAddress(source, labels)}></iframe>
		{/key}
	{:else}
		<section class="words muted">The viewer starts…</section>
	{/if}
</div>

<style>
	.window {
		display: flex;
		flex-direction: column;
		height: 100dvh;
		background: #000;
	}
	header {
		flex: none;
		flex-wrap: nowrap;
		gap: 8px;
		padding: 5px 10px;
		background: var(--card);
		border-bottom: 1px solid var(--line);
	}
	.node {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		direction: rtl; /* a long path keeps its end, which names the node; the text itself is `ltr` */
		text-align: left;
	}
	.hint {
		white-space: nowrap;
	}
	button {
		white-space: nowrap;
	}
	iframe {
		flex: 1;
		min-height: 0;
		width: 100%;
		border: none;
		background: #000;
	}
	.words {
		margin: auto;
		max-width: 460px;
		padding: 18px 22px;
		background: var(--card);
		border-radius: 8px;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	pre {
		margin: 0;
	}
</style>
