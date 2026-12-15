<script>
	// A step, as a small chip in its colour: the column of steps beside the tree, and
	// wherever a node says which step made it. `id`: the id of the step, in
	// `data-step` as the outline has it; `index`: its place in the workflow
	// (`steps.js`); `name`: the words on the chip, the id when there are none.
	import { stepColour } from './steps.js';

	let { id, name = id, index, title = undefined, ...rest } = $props();
</script>

<span class="step-chip" style:--step={stepColour(index, id)} {title} data-step={id} {...rest}>
	<span class="swatch" aria-hidden="true"></span>{name}
</span>

<style>
	/* The square of the step on its band: the colour at --step-band on white. */
	.step-chip {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		max-width: 100%;
		border-radius: var(--radius-sm);
		padding: 0 6px 0 5px;
		font-size: var(--text-xs);
		line-height: 16px;
		color: var(--ink);
		background: color-mix(in srgb, var(--step) var(--step-band), var(--card));
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.swatch {
		width: 8px;
		height: 8px;
		border-radius: 2px;
		background: var(--step);
		flex: none;
	}
</style>
