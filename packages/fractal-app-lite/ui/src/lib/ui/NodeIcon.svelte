<script>
	// The icon of a type of node (plate, well, image, label, table, and a diamond for
	// any other), in the colour of the type: the same in the tree, the graph and the
	// editor. A `ghost` is a node that does not exist yet: a dashed line. `title`
	// names it for a person; with no title the icon is only decoration.
	import { iconOf, iconType } from './icons.js';

	let { type, size = 14, ghost = false, title = undefined, ...rest } = $props();

	const shown = $derived(iconType(type));
</script>

<svg
	class="node-icon {shown}"
	class:ghost
	width={size}
	height={size}
	viewBox="0 0 16 16"
	data-type={type}
	role={title ? 'img' : undefined}
	aria-hidden={title ? undefined : 'true'}
	aria-label={title}
	{...rest}
>
	{#if title}<title>{title}</title>{/if}
	{#each iconOf(type) as [tag, { fill, ...attributes }]}
		<svelte:element this={tag} class:fill {...attributes} />
	{/each}
</svg>

<style>
	.node-icon {
		flex: none;
		color: var(--type-other);
		vertical-align: -2px;
	}
	.node-icon :global(*) {
		fill: none;
		stroke: currentColor;
		stroke-width: 1.5;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.node-icon :global(.fill) {
		fill: currentColor;
		stroke: none;
	}
	.ghost :global(*:not(.fill)) {
		stroke-dasharray: 2 1.6;
	}
	.ghost :global(.fill) {
		opacity: 0.4;
	}
	.plate {
		color: var(--type-plate);
	}
	.well {
		color: var(--type-well);
	}
	.image {
		color: var(--type-image);
	}
	.label {
		color: var(--type-label);
	}
	.table {
		color: var(--type-table);
	}
	.collection {
		color: var(--type-collection);
	}
</style>
