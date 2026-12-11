<script>
	// One comparison: a question on two results that no number tells apart. One
	// image, its two labels side by side in two viewers whose cameras move together,
	// a switch for the image alone, and the choice of the person: "Keep A" or "Keep
	// B". The one that asked, an agent or the person, reads the choice on the server.
	//
	// The application opens no file of a dataset: the page asks where the files are,
	// as the window of the viewer does, and the two viewers read the image there.
	import { untrack } from 'svelte';
	import { api } from '$lib/api.js';
	import { NodeIcon, Segmented } from '$lib/ui';
	import { keepAlive } from '$lib/viewer/alive.js';
	import { COMPARE } from '$lib/words.js';
	import { together } from './cameras.js';
	import { keptLetter, sidesOf } from './comparison.js';
	import Viewer from './Viewer.svelte';

	// `onchosen(comparison)`: the person chose, and this is the comparison now.
	// `onstale()`: the server refused the choice, so the page reads the comparison again.
	let { dataset, comparison, onchosen = () => {}, onstale = () => {} } = $props();

	const base = $derived(`/datasets/${encodeURIComponent(dataset)}`);
	const image = $derived(comparison.image);
	const sides = $derived(sidesOf(comparison));
	const kept = $derived(keptLetter(comparison));

	const cameras = together();
	const SHOW = [
		{ value: 'labels', label: COMPARE.withLabels, title: COMPARE.withLabelsTitle },
		{ value: 'image', label: COMPARE.imageOnly, title: COMPARE.imageOnlyTitle }
	];

	let found = $state(null); // where the files are: { url, node }
	let error = $state(null);
	let round = $state(0); // a new number loads the two viewers again
	let show = $state('labels');
	let choosing = $state(false);
	let refused = $state(null);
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

	const again = () => read(dataset, image);

	$effect(() => {
		const [name, node] = [dataset, image];
		untrack(() => read(name, node));
	});

	// The page keeps the server of the files alive while it is open, and asks for it
	// again when it is gone: the two viewers then load again, on the camera of before.
	$effect(() => {
		const address = found?.node;
		if (address) return keepAlive(address, again);
	});

	async function keep(key) {
		choosing = true;
		refused = null;
		try {
			onchosen(await api.post(`${base}/comparisons/${encodeURIComponent(comparison.id)}/choice`, { choice: key }));
		} catch (reason) {
			// Another window chose first, and the choice of a comparison is made one
			// time: the page reads the comparison again, and says that its choice stands.
			refused = reason?.message || String(reason);
			onstale();
		} finally {
			choosing = false;
		}
	}
</script>

<div class="comparison" data-testid="comparison" data-id={comparison.id} data-kind={comparison.state} data-choice={comparison.choice}>
	<header class="head">
		{#if comparison.author.kind === 'agent'}
			<span class="cap" data-testid="compare-author">{COMPARE.asks(comparison.author.name)}</span>
		{/if}
		<h2 class="text-title-xl" data-testid="compare-question">{comparison.question}</h2>
		<div class="row tools">
			<span class="mono path" title="{COMPARE.image}: {image}">
				<NodeIcon type="image" /> <bdi dir="ltr" data-testid="compare-image">{image}</bdi>
			</span>
			{#if kept}
				<span class="chip ok" data-testid="compare-chosen">{COMPARE.chosen(kept)}</span>
			{:else}
				<span class="chip accent" data-testid="compare-open">{COMPARE.open}</span>
			{/if}
			<span class="grow"></span>
			<span class="cap">{COMPARE.show}</span>
			<Segmented options={SHOW} bind:value={show} label={COMPARE.show} data-testid="compare-show" />
			<button class="quiet" title={COMPARE.loadAgainTitle} onclick={again}>↻ {COMPARE.loadAgain}</button>
		</div>
	</header>
	{#if refused}
		<p class="notice warn" data-testid="compare-refused">{comparison.state === 'chosen' ? COMPARE.alreadyChosen : refused}</p>
	{/if}
	{#if error}
		<section class="card words" data-testid="compare-error">
			<h3>{COMPARE.cannotOpen}</h3>
			<p>{error}</p>
		</section>
	{:else if found}
		<div class="pair">
			{#each sides as side (side.key)}
				<section
					class="side"
					class:kept={side.kept}
					aria-label="{side.letter}: {side.name}"
					data-testid="compare-side"
					data-side={side.key}
					data-kept={side.kept}
				>
					<header class="row">
						<span class="letter" aria-hidden="true">{side.letter}</span>
						<span class="name" title="{COMPARE.labelOf(side.letter)}: {side.node}">
							<NodeIcon type="label" size={16} />
							<span data-testid="compare-label">{side.name}</span>
						</span>
						{#if side.note}<span class="text-secondary note" title={side.note} data-testid="compare-note">{side.note}</span>{/if}
						<span class="grow"></span>
						{#if comparison.state === 'open'}
							<button
								class="primary keep"
								data-testid="keep-{side.key}"
								disabled={choosing}
								title={COMPARE.keepTitle(side.letter)}
								onclick={() => keep(side.key)}>{COMPARE.keep(side.letter)}</button
							>
						{:else if side.kept}
							<span class="chip ok">{COMPARE.kept}</span>
						{:else}
							<span class="muted small">{COMPARE.notKept}</span>
						{/if}
					</header>
					<Viewer
						{dataset}
						{image}
						side={side.key}
						source={found.node}
						files={found.url}
						label={side.label}
						labelsOn={show === 'labels'}
						{cameras}
						{round}
						onerror={(reason) => (error = reason?.message || String(reason))}
					/>
				</section>
			{/each}
		</div>
		<p class="muted small hint">{COMPARE.together}</p>
	{:else}
		<section class="words muted">{COMPARE.starts}</section>
	{/if}
</div>

<style>
	.comparison {
		flex: 1;
		min-height: 0;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	.head {
		flex: none;
		display: flex;
		flex-direction: column;
		gap: 2px;
	}
	.tools {
		gap: 8px;
		margin-top: 4px;
	}
	.path {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		color: var(--ink-2);
		overflow-wrap: anywhere;
	}
	.pair {
		flex: 1;
		min-height: 320px;
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
		gap: 10px;
	}
	.side {
		display: flex;
		flex-direction: column;
		min-height: 0;
		background: var(--card);
		border: 1px solid var(--line);
		border-radius: var(--radius-lg);
		overflow: hidden;
	}
	.side.kept {
		border-color: var(--ok);
		box-shadow: 0 0 0 1px var(--ok);
	}
	.side > header {
		flex: none;
		/* In a narrow window the note and the button go under the name, and are not cut. */
		flex-wrap: wrap;
		gap: 4px 8px;
		padding: 6px 10px;
		min-height: 40px;
	}
	.letter {
		flex: none;
		display: grid;
		place-items: center;
		width: 26px;
		height: 26px;
		border-radius: var(--radius);
		font-size: var(--text-lg);
		font-weight: var(--weight-bold);
		background: var(--accent-soft);
		color: var(--accent);
	}
	.kept .letter {
		background: var(--ok-soft);
		color: var(--ok);
	}
	.name {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		font-size: var(--text-lg);
		font-weight: var(--weight-bold);
		white-space: nowrap;
	}
	.note {
		max-width: 100%;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.keep {
		flex: none;
		font-weight: var(--weight-bold);
		padding: 4px 14px;
	}
	.hint {
		flex: none;
		margin: 0;
	}
	.words {
		margin: auto;
		max-width: 460px;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	.words p {
		margin: 0;
	}
</style>
