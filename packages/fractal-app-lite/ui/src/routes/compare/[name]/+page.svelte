<script>
	// The comparisons of a project. With `id` in the address, one comparison: one
	// image, its two labels side by side, and the choice of the person. With none,
	// the list of them, where a person opens a new one with no agent.
	//
	// An agent opens a comparison and waits for the choice (`ask_to_compare`,
	// `wait_for_choice`); the page of the project offers to come here. The server
	// tells on the websocket of the dataset when a comparison is opened or chosen:
	// the page then reads again what it shows.
	import { untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { page as route } from '$app/state';
	import { api, events } from '$lib/api.js';
	import { compareAddress } from '$lib/compare/comparison.js';
	import Comparison from '$lib/compare/Comparison.svelte';
	import Comparisons from '$lib/compare/Comparisons.svelte';
	import { catalog } from '$lib/stores/catalog.svelte.js';
	import { COMPARE } from '$lib/words.js';

	const dataset = $derived(route.params.name);
	const id = $derived(route.url.searchParams.get('id'));
	// The title of the project is what a person reads; its name is the name of its dataset.
	const title = $derived(catalog.datasets.find((one) => one.name === dataset)?.project?.title ?? dataset);

	let one = $state(null); // the comparison of the address
	let all = $state(null); // the comparisons of the dataset, and its nodes: { comparisons, nodes }
	let missing = $state(null); // 'project' or 'comparison': what the server does not have
	let error = $state(null);
	let known = $state(null); // the dataset that the server has: the page listens to it
	let asked = 0;
	// The nodes are the heavy part of the list, and feed only the form of a new
	// comparison: a read asks for them when the ones of the page are older than what
	// changed them last. `nodesDue` counts these changes, and `nodesRead` is the
	// count that the nodes of the page answer.
	let nodesDue = 1;
	let nodesRead = 0;

	const AGAIN_AFTER = 150; // ms: a run tells of many changes in a row, and the page reads one time for them

	async function read(name, which) {
		const mine = ++asked;
		const base = `/datasets/${encodeURIComponent(name)}`;
		const due = nodesDue;
		const held = all !== null && nodesRead === due; // the nodes of the page are the last ones
		try {
			const found = which
				? await api.get(`${base}/comparisons/${encodeURIComponent(which)}`)
				: await Promise.all([api.get(`${base}/comparisons`), held ? null : api.get(`${base}/nodes`)]);
			if (mine !== asked) return;
			if (which) one = found;
			else {
				all = { comparisons: found[0], nodes: found[1] ?? all.nodes };
				if (found[1]) nodesRead = due;
			}
			[missing, error, known] = [null, null, name];
		} catch (reason) {
			if (mine !== asked) return;
			if (reason.status === 404) {
				// The dataset, or the comparison of the address: the list tells which.
				const there = which ? await api.get(`${base}/comparisons`).then(() => true, () => false) : false;
				if (mine !== asked) return;
				[missing, known] = [there ? 'comparison' : 'project', there ? name : null];
			} else error = reason?.message || String(reason);
		}
	}

	$effect(() => {
		const [name, which] = [dataset, id];
		untrack(() => {
			[one, all, missing, error] = [null, null, null, null];
			nodesRead = 0;
			read(name, which);
		});
	});

	// A comparison that is opened or chosen, by an agent or in another window: the
	// page reads again. The first message of the websocket says to read all, too.
	//
	// A run tells of a change at each of its jobs, and each one changes the nodes: a
	// page that read the nodes each time asked for all of them some hundred times in
	// one run of a large project. So the page reads the nodes again when the dataset
	// is busy no more, when the server says to read all, and at a change that comes
	// while the dataset is not busy: the server looks at what is busy a few times in
	// a second, and a delete or a sync can start and end between two looks.
	$effect(() => {
		const name = dataset;
		if (known !== name) return;
		let timer = null;
		let busy = null; // what changes the dataset now, as the server said it last
		const stop = events(name, (message) => {
			const now = message.busy ?? null;
			const ended = busy !== null && now === null;
			busy = now;
			if (message.resync || ended || (message.refresh && now === null)) nodesDue++;
			if (!(message.resync || message.refresh || ended || message.comparisons?.length)) return;
			clearTimeout(timer);
			timer = setTimeout(() => read(name, id), AGAIN_AFTER);
		});
		return () => {
			clearTimeout(timer);
			stop();
		};
	});
</script>

<svelte:head><title>{COMPARE.title} · {title}</title></svelte:head>

<div class="page" class:fill={one !== null}>
	<nav class="row small">
		<a href="/projects/{encodeURIComponent(dataset)}" title={COMPARE.back} data-testid="compare-back">← {title}</a>
		{#if id}
			<span class="muted">·</span>
			<a href={compareAddress(dataset)} data-testid="compare-all">{COMPARE.all}</a>
		{/if}
	</nav>
	{#if missing === 'project'}
		<section class="card" data-testid="no-project">
			<h2>{COMPARE.noProject(dataset)}</h2>
			<p class="muted">{COMPARE.noProjectHelp}</p>
			<a href="/projects">{COMPARE.toProjects}</a>
		</section>
	{:else if missing === 'comparison'}
		<section class="card" data-testid="no-comparison">
			<h2>{COMPARE.none(id)}</h2>
			<p class="muted">{COMPARE.noneHelp}</p>
			<a href={compareAddress(dataset)}>{COMPARE.all}</a>
		</section>
	{:else if id && one}
		{#key one.id}
			<Comparison {dataset} comparison={one} onchosen={(now) => (one = now)} onstale={() => read(dataset, id)} />
		{/key}
	{:else if !id && all}
		<h2 class="text-title-xl">{COMPARE.title}</h2>
		<Comparisons
			{dataset}
			comparisons={all.comparisons}
			nodes={all.nodes}
			onopen={(opened) => goto(compareAddress(dataset, opened))}
		/>
	{:else if error}
		<p class="notice" data-testid="compare-page-error">{error}</p>
	{:else}
		<p class="muted">{COMPARE.loading}</p>
	{/if}
</div>

<style>
	/* The list scrolls with the page; one comparison fills the window, and its two
	   viewers take what is left under its line. */
	.page {
		flex: none;
		display: flex;
		flex-direction: column;
		gap: 10px;
		width: 100%;
		max-width: 1100px;
		margin: 0 auto;
		padding: 12px 16px 32px;
	}
	.page.fill {
		flex: 1;
		min-height: 0;
		max-width: none;
		padding-bottom: 10px;
	}
	.card {
		display: flex;
		flex-direction: column;
		gap: 6px;
		align-items: flex-start;
	}
	.card p {
		margin: 0;
	}
</style>
