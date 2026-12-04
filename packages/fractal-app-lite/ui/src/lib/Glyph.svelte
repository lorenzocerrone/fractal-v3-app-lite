<script>
	// What one relation gives for each candidate: no node, one node, or many nodes.
	let { counts, many = false, optional = false } = $props();
</script>

{#if counts}
	<span class="row glyphs">
		{#if counts.one}
			<span class="chip ok" title="{counts.one} candidates get one node">1 → 1 ×{counts.one}</span>
		{/if}
		{#if counts.many}
			<span
				class="chip {many ? 'ok' : 'refuse'}"
				title="{counts.many} candidates get many nodes{many ? '' : ': the argument takes one'}"
				>1 → n ×{counts.many}</span
			>
		{/if}
		{#if counts.none}
			<span
				class="chip {optional ? '' : 'warn'}"
				title="{counts.none} candidates get no node{optional ? '' : ': their job is blocked'}"
				>1 → 0 ×{counts.none}</span
			>
		{/if}
		{#if !counts.one && !counts.many && !counts.none}
			<span class="chip">no candidate</span>
		{/if}
	</span>
{/if}

<style>
	.glyphs {
		gap: 4px;
		font-family: var(--mono);
	}
</style>
