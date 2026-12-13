<script>
	// A button that reads as a link of the look: dark, bold, a thin grey underline. For
	// an action of the page that goes to another thing, as a link does. `class` adds
	// to its own; any other attribute (`onclick`, a `data-testid`) goes on the button.
	let { children, class: more = '', ...rest } = $props();
</script>

<button class="link {more}" {...rest}>{@render children()}</button>

<style>
	.link {
		border: none;
		background: none;
		padding: 0;
		color: var(--ink);
		font-weight: var(--weight-bold);
		text-decoration: underline;
		text-decoration-color: var(--underline);
		text-decoration-thickness: 1px;
		text-underline-offset: 3px;
		text-align: left;
		cursor: pointer;
	}
	.link:hover:not(:disabled) {
		text-decoration-color: var(--ink);
	}
</style>
