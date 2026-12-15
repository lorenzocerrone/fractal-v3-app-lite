<script>
	// The first rows of a table in AnnData, in Parquet or in CSV, in the look of the table of
	// board T6: the first columns, and a menu to choose others. Only the columns in
	// view are read. Of a large table in CSV the page reads the start, and says no
	// count of rows. A table in another format says that it has no preview.
	//
	// `found`: the answer of `readTable` (`read.js`). `note`: what the head of the
	// preview says, the size of the table.
	import { Menu } from '../ui/index.js';
	import { PREVIEW } from '../words.js';
	import { cell, formatWords, shownColumns, sizeWords, toggleColumn } from './table.js';

	let { found, note = $bindable('') } = $props();

	// What tells a column: its name, or its key when the table has one, since two
	// columns of a table in CSV can have one name.
	const keyOf = (one) => one.key ?? one.name;
	const names = $derived(found.read ? found.columns.map(keyOf) : []);
	const titles = $derived(new Map(found.read ? found.columns.map((one) => [keyOf(one), one.name]) : []));
	let chosen = $state(null); // the columns that the person chose, or the first ones
	const shown = $derived(shownColumns(names, chosen));
	const right = $derived(new Set(found.read ? found.columns.filter((one) => one.numeric).map(keyOf) : []));

	// Whether the page knows the count of the rows: not of a table that it read in part.
	const whole = $derived(found.rows !== null && found.rows !== undefined);

	let rows = $state([]);
	let error = $state(null);
	$effect(() => {
		const wanted = shown;
		if (!found.read || !wanted.length) return;
		let gone = false;
		found
			.read(wanted)
			.then((answer) => {
				if (gone) return;
				rows = answer;
				error = null;
			})
			.catch((reason) => {
				if (!gone) error = reason?.message || String(reason);
			});
		return () => (gone = true);
	});

	$effect(() => {
		const facts = [found.columns?.length, formatWords(found.format), sizeWords(found.size)];
		if (!found.read) note = '';
		else note = whole ? PREVIEW.tableFacts(found.rows, ...facts) : PREVIEW.firstFacts(found.first, ...facts);
	});

	const items = $derived(
		names.map((name) => ({
			label: `${shown.includes(name) ? '✓' : ' '} ${titles.get(name)}`,
			onselect: () => (chosen = toggleColumn(names, shown, name))
		}))
	);
</script>

{#if !found.read}
	<p class="muted" data-testid="preview-format" data-format={found.format}>{PREVIEW.format(formatWords(found.format))}</p>
{:else if error}
	<p class="muted">{PREVIEW.failed(error)}</p>
{:else}
	<div class="rows">
		<table data-testid="preview-table" data-rows={rows.length} data-columns={shown.length} data-whole={whole}>
			<thead>
				<tr>
					{#each shown as name}<th class:num={right.has(name)}>{titles.get(name)}</th>{/each}
				</tr>
			</thead>
			<tbody>
				{#each rows as row}
					<tr>
						{#each shown as name}<td class:num={right.has(name)}>{cell(row[name])}</td>{/each}
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
	<div class="foot">
		<span class="muted"
			>{whole ? PREVIEW.rows(rows.length, found.rows) : PREVIEW.firstRows(rows.length)} · {PREVIEW.columns(
				shown.length,
				found.columns.length
			)}</span
		>
		<span class="grow"></span>
		{#if names.length > 1}
			<Menu {items} label={PREVIEW.chooseColumnsLabel} trigger="{PREVIEW.chooseColumns} ▾" data-testid="preview-columns" />
		{/if}
	</div>
{/if}

<style>
	p {
		margin: 0;
	}
	/* A wide table scrolls by itself, in the box. */
	.rows {
		overflow-x: auto;
	}
	table {
		font-family: var(--mono);
		font-size: var(--text-sm);
		font-variant-numeric: tabular-nums;
	}
	th {
		font-weight: var(--weight-bold);
		color: var(--ink);
		white-space: nowrap;
		border-bottom: none;
		padding: 0 10px 6px 0;
	}
	td {
		white-space: nowrap;
		padding: 6px 10px 6px 0;
	}
	th:last-child,
	td:last-child {
		padding-right: 0;
	}
	.foot {
		display: flex;
		align-items: center;
		gap: 10px;
		min-height: 26px;
	}
	/* The menu of the columns is a button of the page, with its words. */
	.foot :global(.trigger) {
		font-size: var(--text-md);
		line-height: inherit;
		padding: 2px 10px;
		color: var(--ink);
		border-color: var(--edge);
	}
	/* The list of the columns is long: it scrolls. */
	.foot :global(.list) {
		max-height: 260px;
		overflow-y: auto;
	}
</style>
