<script>
	// One comparison (boards R and T9): a question on two results that no number
	// tells apart. One image, its two labels side by side in two viewers whose cameras
	// move together, a switch for the image alone, and the choice of the person: "Keep
	// A" or "Keep B". The one that asked, an agent or the person, reads the choice on
	// the server. The head of each side says the values that differ and the run that
	// made it; what differs is under the two viewers (`children`).
	//
	// The application opens no file of a dataset: the page asks where the files are,
	// as the window of the viewer does, and the two viewers read the image there.
	import { untrack } from 'svelte';
	import { api } from '$lib/api.js';
	import { NodeIcon, Segmented } from '$lib/ui';
	import { keepAlive } from '$lib/viewer/alive.js';
	import LinkButton from '$lib/run/LinkButton.svelte';
	import { COMPARE, COMPARISON } from '$lib/words.js';
	import { together } from './cameras.js';
	import { sidesOf, stateOf } from './comparison.js';
	import Viewer from './Viewer.svelte';
	import AgentMark from '../agent/AgentMark.svelte';

	// `onchosen(comparison)`: the person chose, and this is the comparison now.
	// `onstale()`: the server refused the choice, so the page reads the comparison again.
	// `about`: for each side by its key, { values: [{ parameter, value }], run: { id,
	// label } or null }. `onrun(id)`: show a run. `onall()`: show every comparison.
	let {
		dataset,
		comparison,
		about = {},
		onchosen = () => {},
		onstale = () => {},
		onrun = () => {},
		onall = () => {},
		children = null
	} = $props();

	const base = $derived(`/datasets/${encodeURIComponent(dataset)}`);
	const image = $derived(comparison.image);
	const sides = $derived(sidesOf(comparison));
	const state = $derived(stateOf(comparison));
	const asker = $derived(comparison.author?.kind === 'agent' ? comparison.author.name || null : null);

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
		<div class="row line">
			<h2 class="question" data-testid="compare-question">{comparison.question}</h2>
			{#if asker}
				<AgentMark name={COMPARE.asks(asker)} data-testid="compare-author" />
			{/if}
			{#if state.kind === 'kept'}
				<span class="kept-word" title={COMPARISON.keptTitle(state.letter)} data-testid="compare-chosen">{COMPARISON.kept(state.letter)}</span>
			{:else}
				<span class="waiting" title={COMPARISON.waitingTitle} data-testid="compare-waiting">{COMPARISON.waiting}</span>
			{/if}
			<span class="grow"></span>
			<button title={COMPARISON.allTitle} data-testid="compare-all" onclick={onall}>{COMPARE.all}</button>
		</div>
		<div class="row line">
			<span class="mono path" title="{COMPARE.image}: {image}">
				<NodeIcon type="image" /> <bdi dir="ltr" data-testid="compare-image">{image}</bdi>
			</span>
			<span class="grow"></span>
			<span class="muted" title={COMPARISON.togetherTitle}>{COMPARISON.together}</span>
			<Segmented options={SHOW} bind:value={show} label={COMPARE.show} size="sm" data-testid="compare-show" />
			<button class="quiet" title={COMPARE.loadAgainTitle} onclick={again}>↻ {COMPARE.loadAgain}</button>
		</div>
	</header>
	{#if refused}
		<p class="notice warn" data-testid="compare-refused">{comparison.state === 'chosen' ? COMPARE.alreadyChosen : refused}</p>
	{/if}
	{#if error}
		<section class="box words" data-testid="compare-error">
			<h3>{COMPARE.cannotOpen}</h3>
			<p>{error}</p>
		</section>
	{:else if found}
		<div class="pair">
			{#each sides as side (side.key)}
				{@const facts = about[side.key] ?? { values: [], run: null }}
				<section
					class="side"
					class:kept={side.kept}
					aria-label="{side.letter}: {side.name}"
					data-testid="compare-side"
					data-side={side.key}
					data-kept={side.kept}
				>
					<header class="side-head">
						<span class="letter" aria-hidden="true">{side.letter}</span>
						<span class="name mono" title="{COMPARE.labelOf(side.letter)}: {side.node}" data-testid="compare-label">{side.name}</span>
						<span class="grow"></span>
						{#if facts.values.length}
							<span class="facts" data-testid="compare-facts">
								{#each facts.values as one, at (at)}
									<span class="fact" title="{one.parameter} {one.value}"><span class="mono">{one.parameter}</span> <b>{one.value}</b></span>
								{/each}
							</span>
						{/if}
						{#if facts.run}
							{#if facts.values.length}<span class="muted" aria-hidden="true">·</span>{/if}
							<LinkButton class="run" title={COMPARISON.runTitle} data-testid="compare-run" data-run={facts.run.id} onclick={() => onrun(facts.run.id)}
								>{facts.run.label}</LinkButton
							>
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
					<footer class="side-foot">
						{#if side.note}
							{#if asker}<AgentMark name={asker} />{/if}
							<span class="note" data-testid="compare-note">{side.note}</span>
						{:else}
							<span class="grow"></span>
						{/if}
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
					</footer>
				</section>
			{/each}
		</div>
		{@render children?.()}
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
		gap: 12px;
	}
	.head {
		flex: none;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	.line {
		gap: 10px;
	}
	.question {
		margin: 0;
		font-size: 20px;
		font-weight: var(--weight-title);
		letter-spacing: -0.02em;
		line-height: 1.15;
	}
	/* The state of the comparison: waiting is the pale petrol of "it runs next", with
	   its border; kept is the green word of a state. */
	.waiting {
		padding: 0 7px;
		border-radius: 4px;
		border: 1px solid var(--accent);
		background: var(--accent-soft);
		color: var(--ink);
		font-weight: var(--weight-bold);
		white-space: nowrap;
	}
	.kept-word {
		color: var(--ok);
		font-weight: var(--weight-bold);
		white-space: nowrap;
	}
	.path {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		overflow-wrap: anywhere;
	}
	/* The two sides in one grid: their heads in one row, their viewers in one, their
	   feet in one. A long note makes both feet higher, and the two viewers keep one
	   height. */
	.pair {
		flex: 1;
		min-height: 320px;
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
		grid-template-rows: auto minmax(0, 1fr) auto;
		column-gap: 14px;
	}
	.side {
		grid-row: span 3;
		display: grid;
		grid-template-rows: subgrid;
		grid-template-columns: minmax(0, 1fr);
		min-height: 0;
		background: var(--card);
		border: 1px solid var(--line);
		border-radius: var(--radius);
		overflow: hidden;
	}
	.side.kept {
		border-color: var(--ok);
		box-shadow: 0 0 0 1px var(--ok);
	}
	.side-head {
		flex: none;
		display: flex;
		align-items: center;
		gap: 9px;
		min-height: 36px;
		padding: 0 14px;
		border-bottom: 1px solid var(--line);
		white-space: nowrap;
	}
	.letter {
		flex: none;
		display: grid;
		place-items: center;
		width: 22px;
		height: 22px;
		border-radius: 5px;
		font-weight: var(--weight-title);
		background: var(--ink);
		color: var(--card);
	}
	.kept .letter {
		background: var(--ok);
	}
	/* The name, the values that differ and the run: the values give way first, then
	   the name; the run stays whole. */
	.name {
		flex: none;
		max-width: 50%;
		overflow: hidden;
		text-overflow: ellipsis;
		font-weight: var(--weight-bold);
	}
	.facts {
		flex: 0 1 auto;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.fact + .fact::before {
		content: ' · ';
		color: var(--muted);
	}
	.side-head > :global(.run) {
		flex: none;
	}
	.side :global(.viewer) {
		margin: 12px 14px 0;
		border-radius: 4px;
		overflow: hidden;
	}
	/* The note, whole: the words of an agent are theirs. The choice at the right. */
	.side-foot {
		display: flex;
		align-items: center;
		gap: 10px;
		min-height: 28px;
		padding: 10px 14px 12px;
	}
	.note {
		min-width: 0;
		color: var(--muted);
	}
	.side-foot > :global(*) {
		flex: none;
	}
	.side-foot > .note {
		flex: 1 1 0;
	}
	.box {
		border: 1px solid var(--line);
		border-radius: var(--radius);
		background: var(--card);
		padding: 10px 14px;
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
