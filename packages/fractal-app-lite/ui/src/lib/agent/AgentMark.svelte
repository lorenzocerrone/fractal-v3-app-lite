<script>
	// The mark of an agent (step A1, boards S and T10): a diamond and its name, in the
	// violet of an agent, on what an agent made or changed. The name is always
	// written: the colour and the shape are never the only sign. `name`: its name, and
	// the words that go with it ("Claude asks"). Any other attribute (a `title`, a
	// `data-testid`) goes on the mark.
	let { name, ...rest } = $props();
</script>

<span class="agent-mark" data-kind="agent" {...rest}><span class="diamond" aria-hidden="true"></span>{name}</span>

<style>
	.agent-mark {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		min-width: 0;
		color: var(--agent);
		font-weight: var(--weight-bold);
		white-space: nowrap;
	}
	/* Drawn, not a character: the text of the mark is its name only. */
	.diamond {
		flex: none;
		width: 6px;
		height: 6px;
		background: var(--agent);
		transform: rotate(45deg);
	}
</style>
