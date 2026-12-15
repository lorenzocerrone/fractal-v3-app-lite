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
	/* The chip is in the colour of its state (`--strong`), and so is its dot; its
	   words are in the colour of a text (`--text`). Petrol is never a text: the words
	   of a state in petrol are dark. Green, amber and red are short words of a state. */
	.state-chip {
		--strong: var(--state-queued);
		--soft: var(--state-queued-soft);
		--text: var(--muted);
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
	.count,
	.words {
		color: var(--text);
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
		--text: var(--state-exists);
	}
	.state-chip[data-state='new'] {
		--strong: var(--state-new);
		--soft: var(--state-new-soft);
		--text: var(--ink);
	}
	.state-chip[data-state='rerun'] {
		--strong: var(--state-rerun);
		--soft: var(--state-rerun-soft);
		--text: var(--ink);
	}
	.state-chip[data-state='running'] {
		--strong: var(--state-running);
		--soft: var(--state-running-soft);
		--text: var(--ink);
	}
	.state-chip[data-state='blocked'] {
		--strong: var(--state-blocked);
		--soft: var(--state-blocked-soft);
		--text: var(--state-blocked);
	}
	.state-chip[data-state='failed'] {
		--strong: var(--state-failed);
		--soft: var(--state-failed-soft);
		--text: var(--state-failed);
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
	/* A quiet chip, beside a row that has a colour already: the dot says the state,
	   the words are soft; a failure stays red. */
	.state-chip.quiet:not([data-state='failed']) {
		--text: var(--muted);
	}
	.state-chip.unknown {
		--strong: var(--muted);
		--soft: var(--page);
	}
</style>
