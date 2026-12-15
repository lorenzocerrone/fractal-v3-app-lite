<script>
	// What changed from one workflow to another, as a table (board T8): one row for a
	// step that was added or removed, with where it is or was, and one row for each
	// part of a change, with its value on each side. The words are the ones of
	// `workflow/diff.js`. A step that the workflow of now holds is a link to its editor.
	import LinkButton from '../run/LinkButton.svelte';
	import { select } from '../stores/selection.svelte.js';
	import { flow } from '../stores/workflow.svelte.js';
	import { scanColour, stepColourOf } from '../ui/index.js';
	import { CHANGES, RUN_WORKFLOW } from '../words.js';
	import { changeRows } from './versions.js';

	// `changes`: of `diff(before, after)`. `from` and `to`: the names of the two sides.
	let { changes, before, after, from, to } = $props();

	const rows = $derived(changeRows(changes, before, after));
	const inDraft = (row) =>
		(row.kind === 'step' || row.kind === 'scan') && [...(flow.draft?.steps || []), ...(flow.draft?.scans || [])].some((one) => one.id === row.id);
	const colour = (row) => (row.kind !== 'step' ? scanColour(row.id) : stepColourOf(row.change === 'removed' ? before : after, row.id));
	const TONES = { changed: 'accent', added: 'accent', removed: 'offer' };
</script>

<table class="changes" data-testid="changes-list">
	<thead>
		<tr><th></th><th>{CHANGES.step}</th><th>{CHANGES.part}</th><th>{from}</th><th>{to}</th></tr>
	</thead>
	<tbody>
		{#each rows as row, index (index)}
			<tr class:first={row.first} data-testid="change-row" data-change={row.change} data-kind={row.kind} data-id={row.id} data-what={row.key}>
				<td class="mark"
					>{#if row.first}<span class="chip {TONES[row.change]}" data-testid="change-mark">{CHANGES.marks[row.change]}</span>{/if}</td
				>
				<td class="step" style:--step={colour(row)}
					>{#if row.first}<span class="square" aria-hidden="true"></span>{#if row.change === 'removed'}<s
								title={RUN_WORKFLOW.notNow}>{row.name}</s
							>{:else if inDraft(row)}<LinkButton title={RUN_WORKFLOW.showIt} onclick={() => select({ step: row.id }, { link: true })}
								>{row.name}</LinkButton
							>{:else}<b>{row.name}</b>{/if}{#if row.kind !== 'step'}<span class="muted small"> {CHANGES.kinds[row.kind] ?? row.kind}</span>{/if}{/if}</td
				>
				<td class:mono={row.value}>{row.what}</td>
				<td class="side before" class:mono={row.value}>{row.before}</td>
				<td class="side after" class:mono={row.value} class:value={row.value}>{row.after}</td>
			</tr>
		{/each}
	</tbody>
</table>

<style>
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
	td {
		height: 28px;
		padding: 3px 8px;
		vertical-align: middle;
		border-bottom: none;
		overflow-wrap: anywhere;
	}
	/* A line above the first row of each change, none between its parts. */
	tr.first td {
		border-top: 1px solid var(--line);
	}
	.mark {
		width: 1%;
	}
	.mark .chip {
		border-radius: var(--radius-sm);
		font-weight: var(--weight-bold);
	}
	.step {
		white-space: nowrap;
	}
	.square {
		display: inline-block;
		width: 9px;
		height: 9px;
		margin-right: 7px;
		border-radius: 2px;
		background: var(--step);
	}
	s {
		color: var(--muted);
		font-weight: var(--weight-bold);
	}
	.side.before {
		color: var(--muted);
	}
	.side.after.value {
		font-weight: var(--weight-bold);
	}
</style>
