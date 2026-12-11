<script>
	// The chip of a state: a dot and a few words in the colour of the state, the same
	// in every pane. The words are the caller's (`lib/words.js`); a count, when there
	// is one, comes before them. `data-state` says the state, for a test.
	//
	// `state`: one of `STATES` (`states.js`). `count`: a number, or nothing. `title`:
	// the tooltip. `quiet`: no fill, for a chip beside a row that has a colour already.
	// Any other attribute (a `data-testid`) goes on the chip.
	import { isState } from './states.js';

	let { state, count = null, title = undefined, quiet = false, children, ...rest } = $props();
</script>

<span class="state-chip" class:quiet class:unknown={!isState(state)} data-state={state} {title} {...rest}>
	<span class="dot" aria-hidden="true"></span>
	{#if count !== null && count !== undefined}<span class="count">{count}</span>{/if}
	{#if children}<span class="words">{@render children()}</span>{/if}
</span>

<style>
	.state-chip {
		--strong: var(--state-queued);
		--soft: var(--state-queued-soft);
		display: inline-flex;
		align-items: center;
		gap: 5px;
		border-radius: 999px;
		padding: 0 8px 0 6px;
		font-size: var(--text-xs);
		font-weight: var(--weight-medium);
		line-height: 18px;
		white-space: nowrap;
		background: var(--soft);
		color: var(--strong);
	}
	.state-chip.quiet {
		background: none;
		padding: 0;
	}
	.dot {
		width: 7px;
		height: 7px;
		border-radius: 50%;
		background: var(--strong);
		flex: none;
	}
	.count {
		font-variant-numeric: tabular-nums;
		font-weight: var(--weight-bold);
	}
	.state-chip[data-state='exists'] {
		--strong: var(--state-exists);
		--soft: var(--state-exists-soft);
	}
	.state-chip[data-state='new'] {
		--strong: var(--state-new);
		--soft: var(--state-new-soft);
	}
	.state-chip[data-state='rerun'] {
		--strong: var(--state-rerun);
		--soft: var(--state-rerun-soft);
	}
	.state-chip[data-state='running'] {
		--strong: var(--state-running);
		--soft: var(--state-running-soft);
	}
	.state-chip[data-state='blocked'] {
		--strong: var(--state-blocked);
		--soft: var(--state-blocked-soft);
	}
	.state-chip[data-state='failed'] {
		--strong: var(--state-failed);
		--soft: var(--state-failed-soft);
	}
	/* A node that a run deletes: a hollow dot, the node goes. */
	.state-chip[data-state='deleted'] {
		--strong: var(--state-deleted);
		--soft: var(--state-deleted-soft);
	}
	.state-chip[data-state='deleted'] .dot {
		background: none;
		border: 1.5px solid var(--strong);
	}
	/* A new node does not exist yet: a dashed dot. */
	.state-chip[data-state='new'] .dot {
		background: none;
		border: 1.5px dashed var(--strong);
	}
	.state-chip.unknown {
		--strong: var(--muted);
		--soft: var(--page);
	}
</style>
