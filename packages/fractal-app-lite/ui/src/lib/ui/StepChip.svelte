<script>
	// A step, as a small chip in its colour: the column of steps beside the tree, and
	// wherever a node says which step made it. `index`: the place of the step in the
	// workflow (`steps.js`); `name`: the words on the chip.
	import { stepColour } from './steps.js';

	let { name, index, title = undefined, ...rest } = $props();
</script>

<span class="step-chip" style:--step={stepColour(index)} {title} data-step={name} {...rest}>
	<span class="swatch" aria-hidden="true"></span>{name}
</span>

<style>
	.step-chip {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		max-width: 100%;
		border-radius: var(--radius-sm);
		padding: 0 6px 0 4px;
		font-size: var(--text-xs);
		line-height: 16px;
		color: var(--ink-2);
		background: color-mix(in srgb, var(--step) 12%, var(--card));
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.swatch {
		width: 3px;
		height: 10px;
		border-radius: 2px;
		background: var(--step);
		flex: none;
	}
</style>
