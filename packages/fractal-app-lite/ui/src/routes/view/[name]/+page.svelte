<script>
	// A node of a dataset in vizarr, in a window of its own. The application opens no
	// file of a dataset: this page asks it where the files are, which starts a
	// read-only server of them through the runner, and gives the address of the node
	// to vizarr. vizarr is a React component of the package `@biongff/vizarr`: it
	// loads here and in no other page.
	import { untrack } from 'svelte';
	import { page as route } from '$app/state';
	import { replaceState } from '$app/navigation';
	import { api } from '$lib/api.js';

	const KEEP = 4 * 60_000; // the server of the files ends after 15 minutes with no request

	const dataset = $derived(route.params.name);
	const path = $derived(route.url.searchParams.get('node'));
	const labels = $derived(route.url.searchParams.get('labels'));
	const table = $derived(route.url.searchParams.get('table')); // its regions: `vizarr/regions.jsx`

	let found = $state(null); // where the files are: { url, node }
	let error = $state(null);
	let round = $state(0); // a new number loads the viewer again
	let shown = $state(null); // 'on' when vizarr shows the label, 'missing' when it has none
	let inside = $state(null); // the address that vizarr shows, after a click on a well of a plate
	let stage = $state(null);
	let asked = 0;

	async function read(name, node) {
		const mine = ++asked;
		error = null;
		try {
			const answer = await api.post(`/datasets/${encodeURIComponent(name)}/files`, { path: node });
			if (mine !== asked) return;
			found = answer;
			round++;
		} catch (reason) {
			if (mine !== asked) return;
			found = null;
			error = reason?.message || String(reason);
		}
	}

	const again = () => read(dataset, path);

	// A plugin of the viewer keeps a word of its own in the address (the region of a
	// table, the camera): the page changes the address, and loads nothing again.
	function setQuery(words) {
		const url = new URL(location.href);
		for (const [key, value] of Object.entries(words)) {
			if (value === null || value === undefined) url.searchParams.delete(key);
			else url.searchParams.set(key, value);
		}
		if (url.href !== location.href) replaceState(url, route.state);
	}

	$effect(() => {
		const [name, node] = [dataset, path];
		if (!node) error = 'The address names no node.';
		else untrack(() => read(name, node));
	});

	// vizarr, in the part of the window below the line. It starts again for each
	// address of the files: a new address is a new server.
	$effect(() => {
		const [box, where, label, name, node] = [stage, found, labels, dataset, path];
		void round;
		if (!box || !where) return;
		let gone = false;
		let unmount = null;
		shown = null;
		inside = null;
		import('$lib/viewer/vizarr/mount.jsx')
			.then(({ mount }) => {
				if (gone) return;
				unmount = mount(box, {
					dataset: name,
					node,
					source: where.node,
					files: where.url,
					query: untrack(() => route.url.searchParams),
					setQuery,
					label,
					onLabel: (state) => (shown = state),
					onSource: (address) => (inside = address)
				});
			})
			.catch((reason) => {
				if (!gone) error = `The viewer did not load: ${reason?.message || reason}`;
			});
		return () => {
			gone = true;
			unmount?.();
		};
	});

	// The path of what vizarr shows: the node of the address, or a node inside it.
	const showing = $derived.by(() => {
		const base = found ? `${found.url}/` : null;
		if (!base || !inside?.startsWith(base)) return path;
		try {
			return decodeURI(inside.slice(base.length)).replace(/\/+$/, '') || path;
		} catch {
			return path;
		}
	});

	// The window keeps the server of the files alive while it is open. When the
	// server is gone, after a sleep of the machine or a new start of the
	// application, the page asks for it again and the viewer loads again.
	$effect(() => {
		const address = found?.node;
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

<svelte:head><title>{showing ?? 'viewer'} · {dataset}</title></svelte:head>

<div class="window">
	<header class="row small">
		<span class="mono node" data-testid="view-node" title={showing}><bdi dir="ltr">{showing}</bdi></span>
		{#if table}<span class="chip" data-testid="view-table">table {table}</span>{/if}
		{#if labels}
			<span class="chip" data-testid="view-label" data-state={shown}
				>label {labels}{shown === 'missing' ? ': not found by the viewer' : ''}</span
			>
		{/if}
		<span class="muted">{dataset}</span>
		<span class="grow"></span>
		<span class="muted hint">drag to move · wheel to zoom</span>
		<button class="quiet" title="ask where the files are again, and load the viewer again" onclick={again}>↻ load again</button>
	</header>
	{#if error}
		<section class="words" data-testid="view-error">
			<h3>The viewer cannot open this node</h3>
			<p>{error}</p>
		</section>
	{:else if found}
		<!-- vizarr places some of its parts on the whole window: `stage` is that window for it. -->
		<div class="stage" data-testid="vizarr" bind:this={stage}></div>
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
	.stage {
		flex: 1;
		min-height: 0;
		position: relative;
		overflow: hidden;
		background: #000;
		/* A part of vizarr with `position: fixed` stays inside this box, and under the line. */
		transform: translateZ(0);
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
</style>
