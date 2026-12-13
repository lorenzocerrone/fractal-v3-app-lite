<script>
	// The comparisons of a project, a table of the history (boards O and T7): the
	// question, who asks and the state, the ones that wait first, then the chosen ones,
	// the last one first. A row shows its comparison in the centre. "New comparison"
	// opens the form, where a person opens one with no agent: an image that holds two
	// labels or more, and two of its labels. The page picks nothing for them.
	import { tick } from 'svelte';
	import { api } from '../api.js';
	import { data } from '../stores/data.svelte.js';
	import { page, path } from '../stores/page.svelte.js';
	import { inCentre, select } from '../stores/selection.svelte.js';
	import { authorMark } from '../versions/versions.js';
	import { COMPARE, COMPARISON } from '../words.js';
	import { comparable, request, stateOf } from './comparison.js';
	import { comparisonsHeld, followComparisons, readAllComparisons } from './store.svelte.js';

	followComparisons();

	const all = $derived(comparisonsHeld() ?? []);
	const rows = $derived([
		...all.filter((one) => one.state === 'open'),
		...all.filter((one) => one.state !== 'open').reverse()
	]);
	const images = $derived(comparable(data.nodes));
	const centre = $derived(inCentre());

	let making = $state(false);
	let image = $state('');
	let a = $state('');
	let b = $state('');
	let question = $state(COMPARE.defaultQuestion);
	let working = $state(false);
	let error = $state(null);
	let first = $state();
	let button = $state();

	const labels = $derived(images.find((one) => one.image === image)?.labels ?? []);
	const body = $derived(request({ question, image, a, b }));

	const open = (id) => select({ show: 'comparison', comparison: id }, { link: true });

	async function startMaking() {
		making = true;
		error = null;
		await tick();
		first?.focus();
	}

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
			const { id } = await api.post(path('/comparisons'), body);
			await readAllComparisons();
			making = false;
			[image, a, b, question] = ['', '', '', COMPARE.defaultQuestion];
			open(id);
		} catch (reason) {
			error = reason?.message || String(reason);
		} finally {
			working = false;
		}
	}

	// The form closes, and the focus goes back to the button that opened it.
	async function stopMaking() {
		making = false;
		await tick();
		button?.focus();
	}

	function keys(event) {
		if (event.key !== 'Escape') return;
		event.stopPropagation();
		stopMaking();
	}
</script>

<section class="box" data-testid="history-comparisons">
	<div class="box-head">
		<h3>{COMPARISON.title}</h3>
		<span class="grow"></span>
		<button bind:this={button} title={COMPARISON.freshTitle} disabled={making || !page.name} data-testid="new-comparison-button" onclick={startMaking}
			>{COMPARISON.fresh}</button
		>
	</div>
	{#if making}
		{#if images.length}
			<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
			<form class="fresh" data-testid="new-comparison" onsubmit={start} onkeydown={keys}>
				<label>
					<span class="cap">{COMPARE.image}</span>
					<select bind:this={first} value={image} onchange={pick} data-testid="new-comparison-image">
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
				<div class="row actions">
					<button type="button" class="quiet" data-testid="new-comparison-cancel" onclick={stopMaking}>{COMPARISON.cancel}</button>
					<button class="primary" type="submit" disabled={!body || working} data-testid="new-comparison-start">{COMPARE.start}</button>
				</div>
				{#if error}<p class="notice" data-testid="new-comparison-error">{error}</p>{/if}
			</form>
		{:else}
			<p class="muted small empty" data-testid="nothing-to-compare">{COMPARE.nothingToCompare}</p>
		{/if}
	{/if}
	{#if rows.length === 0}
		<p class="muted small empty" data-testid="comparisons-none">{COMPARISON.none}</p>
	{:else}
		<table data-testid="comparisons">
			<thead><tr><th>{COMPARISON.comparison}</th><th>{COMPARISON.by}</th><th class="num">{COMPARISON.state}</th></tr></thead>
			<tbody>
				{#each rows as one (one.id)}
					{@const mark = authorMark(one.author)}
					{@const state = stateOf(one)}
					<tr
						class="pick"
						class:chosen={centre.kind === 'comparison' && centre.id === one.id}
						title={COMPARISON.openRow}
						data-testid="comparison-row"
						data-id={one.id}
						data-kind={one.state}
						data-choice={one.choice}
						onclick={() => open(one.id)}
					>
						<td class="what"
							><button
								class="open"
								data-testid="comparison-open"
								aria-label="{one.question}: {COMPARISON.openRow}"
								onclick={(event) => {
									event.stopPropagation();
									open(one.id);
								}}>{one.question}</button
							></td
						>
						<td><span class="chip {mark.kind === 'agent' ? 'accent' : ''}" title={mark.title} data-kind={mark.kind}>{mark.label}</span></td>
						<td class="num"
							>{#if state.kind === 'kept'}<span class="kept" title={COMPARISON.keptTitle(state.letter)}>{COMPARISON.kept(state.letter)}</span
								>{:else}<span class="waiting" title={COMPARISON.waitingTitle}>{COMPARISON.waiting}</span>{/if}</td
						>
					</tr>
				{/each}
			</tbody>
		</table>
	{/if}
</section>

<style>
	/* The box and the table of the history (`run/HistoryTab.svelte`). */
	.box {
		min-width: 0;
		overflow-x: auto;
		border: 1px solid var(--line);
		border-radius: var(--radius);
		background: var(--card);
		padding: 0 0 6px;
	}
	.box-head {
		display: flex;
		align-items: center;
		gap: 10px;
		min-height: 40px;
		padding: 4px 12px;
	}
	.box-head h3 {
		font-weight: var(--weight-title);
	}
	.empty {
		margin: 4px 12px 8px;
	}
	th {
		height: 26px;
		padding: 0 8px;
		vertical-align: middle;
		font-size: var(--text-xs);
		font-weight: var(--weight-bold);
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: var(--muted);
		white-space: nowrap;
	}
	th:first-child,
	td:first-child {
		padding-left: 12px;
	}
	th:last-child,
	td:last-child {
		padding-right: 12px;
	}
	td {
		height: 30px;
		padding: 3px 8px;
		vertical-align: middle;
		white-space: nowrap;
		border-bottom: none;
		border-top: 1px solid var(--line);
	}
	/* The question takes the room that the other columns leave, and cuts its text. */
	.what {
		width: 100%;
		min-width: 150px;
		max-width: 0;
	}
	.open {
		display: block;
		max-width: 100%;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		border: none;
		background: none;
		padding: 0;
		font: inherit;
		color: inherit;
		text-align: left;
		cursor: pointer;
	}
	.open:focus-visible {
		outline-offset: -2px;
	}
	.pick {
		cursor: pointer;
	}
	.pick:hover td {
		background: var(--band);
	}
	.pick.chosen td {
		background: var(--centre);
	}
	/* Waiting: the pale blue with its border; kept: the green word of a state. */
	.waiting {
		padding: 0 7px;
		border-radius: 4px;
		border: 1px solid var(--accent);
		background: var(--accent-soft);
		font-weight: var(--weight-bold);
	}
	.kept {
		color: var(--ok);
		font-weight: var(--weight-bold);
	}
	.fresh {
		display: flex;
		align-items: flex-end;
		flex-wrap: wrap;
		gap: 10px;
		margin: 0 12px 10px;
		padding: 10px 12px;
		border-radius: var(--radius);
		background: var(--band);
	}
	label {
		display: flex;
		flex-direction: column;
		gap: 2px;
	}
	label.wide {
		flex: 1;
		min-width: 200px;
	}
	select {
		min-width: 140px;
		padding: 3px 6px;
	}
	input {
		padding: 3px 6px;
	}
	.actions {
		gap: 6px;
	}
	.notice {
		flex-basis: 100%;
		margin: 0;
	}
</style>
