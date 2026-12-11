<script>
	// The comparisons of a project: the ones that wait for a choice, the ones that are
	// chosen, and a new one. A person opens a comparison here with no agent: an image
	// that holds two labels or more, and two of its labels. The page picks nothing for
	// them.
	//
	// `comparisons`: the comparisons of the dataset, in the order of the server.
	// `nodes`: its node records. `onopen(id)`: a new comparison was opened.
	import { api } from '$lib/api.js';
	import { NodeIcon } from '$lib/ui';
	import { COMPARE } from '$lib/words.js';
	import { comparable, compareAddress, keptLetter, request, sidesOf } from './comparison.js';

	let { dataset, comparisons, nodes, onopen = () => {} } = $props();

	const waiting = $derived(comparisons.filter((one) => one.state === 'open'));
	// The last one chosen comes first.
	const chosen = $derived(comparisons.filter((one) => one.state !== 'open').reverse());
	const images = $derived(comparable(nodes));

	let image = $state('');
	let a = $state('');
	let b = $state('');
	let question = $state(COMPARE.defaultQuestion);
	let working = $state(false);
	let error = $state(null);

	const labels = $derived(images.find((one) => one.image === image)?.labels ?? []);
	const body = $derived(request({ question, image, a, b }));

	// Another image has other labels.
	function pick(event) {
		image = event.currentTarget.value;
		a = '';
		b = '';
	}

	async function start(event) {
		event.preventDefault();
		if (!body || working) return;
		working = true;
		error = null;
		try {
			const { id } = await api.post(`/datasets/${encodeURIComponent(dataset)}/comparisons`, body);
			onopen(id);
		} catch (reason) {
			error = reason?.message || String(reason);
		} finally {
			working = false;
		}
	}
</script>

{#snippet row(one)}
	{@const kept = keptLetter(one)}
	<li class="card one" data-testid="comparison-row" data-id={one.id} data-kind={one.state}>
		<div class="what">
			<a class="question" href={compareAddress(dataset, one.id)}>{one.question}</a>
			<div class="row small facts">
				{#if one.author.kind === 'agent'}<span class="text-secondary">{COMPARE.asks(one.author.name)}</span>{/if}
				<span class="mono path"><NodeIcon type="image" /> {one.image}</span>
				{#each sidesOf(one) as side (side.key)}
					<span class="chip" class:ok={side.kept}>
						<b>{side.letter}</b>
						{side.name}{side.note ? ` · ${side.note}` : ''}
					</span>
				{/each}
			</div>
		</div>
		{#if kept}<span class="chip ok">{COMPARE.chosen(kept)}</span>{/if}
		<a class="button" href={compareAddress(dataset, one.id)}>{COMPARE.openIt}</a>
	</li>
{/snippet}

<section class="group">
	<h3>{COMPARE.openOnes}</h3>
	{#if waiting.length}
		<ul class="list" data-testid="comparisons-open">
			{#each waiting as one (one.id)}{@render row(one)}{/each}
		</ul>
	{:else}
		<p class="muted" data-testid="comparisons-none">{COMPARE.noneOpen}</p>
	{/if}
</section>

<section class="group">
	<h3>{COMPARE.fresh}</h3>
	{#if images.length}
		<form class="card fresh" data-testid="new-comparison" onsubmit={start}>
			<p class="text-secondary help">{COMPARE.freshHelp}</p>
			<div class="fields">
				<label>
					<span class="cap">{COMPARE.image}</span>
					<select value={image} onchange={pick} data-testid="new-comparison-image">
						<option value="" disabled>{COMPARE.choose}</option>
						{#each images as one (one.image)}<option value={one.image}>{one.image}</option>{/each}
					</select>
				</label>
				<label>
					<span class="cap">{COMPARE.labelOf('A')}</span>
					<select bind:value={a} disabled={!image} data-testid="new-comparison-a">
						<option value="" disabled>{COMPARE.choose}</option>
						{#each labels as one (one.path)}<option value={one.path} disabled={one.path === b}>{one.name}</option>{/each}
					</select>
				</label>
				<label>
					<span class="cap">{COMPARE.labelOf('B')}</span>
					<select bind:value={b} disabled={!image} data-testid="new-comparison-b">
						<option value="" disabled>{COMPARE.choose}</option>
						{#each labels as one (one.path)}<option value={one.path} disabled={one.path === a}>{one.name}</option>{/each}
					</select>
				</label>
				<label class="wide">
					<span class="cap">{COMPARE.question}</span>
					<input bind:value={question} maxlength="1000" data-testid="new-comparison-question" />
				</label>
				<button class="primary" type="submit" disabled={!body || working} data-testid="new-comparison-start">{COMPARE.start}</button>
			</div>
			{#if error}<p class="notice" data-testid="new-comparison-error">{error}</p>{/if}
		</form>
	{:else}
		<p class="muted" data-testid="nothing-to-compare">{COMPARE.nothingToCompare}</p>
	{/if}
</section>

{#if chosen.length}
	<section class="group">
		<h3>{COMPARE.chosenOnes}</h3>
		<ul class="list" data-testid="comparisons-chosen">
			{#each chosen as one (one.id)}{@render row(one)}{/each}
		</ul>
	</section>
{/if}

<style>
	.group {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}
	.group > p {
		margin: 0;
	}
	.list {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	.one {
		display: flex;
		align-items: center;
		gap: 10px;
	}
	.what {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 4px;
	}
	.question {
		font-size: var(--text-lg);
		font-weight: var(--weight-bold);
		color: var(--ink);
		text-decoration: none;
	}
	.question:hover {
		text-decoration: underline;
	}
	.facts {
		gap: 8px;
	}
	.path {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		color: var(--ink-2);
		overflow-wrap: anywhere;
	}
	.fresh {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	.help {
		margin: 0;
	}
	.fields {
		display: flex;
		align-items: flex-end;
		flex-wrap: wrap;
		gap: 10px;
	}
	label {
		display: flex;
		flex-direction: column;
		gap: 2px;
	}
	label.wide {
		flex: 1;
		min-width: 220px;
	}
	select {
		min-width: 150px;
		padding: 3px 6px;
	}
	input {
		padding: 3px 6px;
	}
	.notice {
		margin: 0;
	}
</style>
