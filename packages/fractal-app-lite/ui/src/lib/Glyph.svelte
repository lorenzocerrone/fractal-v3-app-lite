<script>
	// What one relation gives for the jobs of a step, in words: "✓ 1 label each", or
	// "⚠ 3 images have no label" in the colour of a warning. `data-level` says which,
	// and `data-one`, `data-many` and `data-none` hold the counts of the engine.
	import { countWords } from './workspace/bindings.js';

	// `type`: the noun of the argument; `per`: the noun of the primary argument.
	let { counts, many = false, optional = false, type = 'node', per = 'input' } = $props();

	const words = $derived(countWords(counts, { type, per, many, optional }));
</script>

{#if words}
	<span
		class="chip glyph {words.level === 'quiet' ? '' : words.level}"
		data-testid="relation-count"
		data-level={words.level}
		data-one={counts.one ?? 0}
		data-many={counts.many ?? 0}
		data-none={counts.none ?? 0}
		title={words.title}>{words.text}</span
	>
{/if}

<style>
	.glyph {
		font-variant-numeric: tabular-nums;
	}
</style>
