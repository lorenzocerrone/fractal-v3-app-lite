<script module>
	// Whether the view is built: the centre shows it for `show=history`
	// (`centre/views.js`).
	export const filled = true;
</script>

<script>
	// The history in the centre: the History tab of the drawer of before, as it was
	// (the runs, and the scans of the raw data). The status line opens it. Step 5 of
	// the plan of the centre pane makes it the history of board O.
	import HistoryTab from '../run/HistoryTab.svelte';
	import { RUNS } from '../words.js';
</script>

<div class="view" data-testid="history-view">
	<h2 class="text-title-xl">{RUNS.history}</h2>
	<HistoryTab />
</div>

<style>
	.view {
		display: flex;
		flex-direction: column;
		gap: 14px;
		min-width: 0;
	}
	/* The two tables one under the other: the centre is narrower than the drawer was. */
	.view :global(.history) {
		grid-template-columns: minmax(0, 1fr);
	}
	h2 {
		font-weight: var(--weight-title);
		letter-spacing: -0.02em;
	}
</style>
