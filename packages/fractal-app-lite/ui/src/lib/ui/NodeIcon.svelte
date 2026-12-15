<script>
	// The icon of a type of node (plate, well, image, label, table, and a diamond for
	// any other): the same in the tree, the graph and the editor. Its colour is the
	// one of the step that made the node (`colour`, from `steps.js`), and the grey of
	// a scan where no step did. A `ghost` is a node that does not exist yet: a dashed
	// line. `title` names it for a person; with no title the icon is only decoration.
	import { iconOf, iconType } from './icons.js';

	let { type, size = 14, ghost = false, colour = undefined, title = undefined, ...rest } = $props();

	const shown = $derived(iconType(type));
</script>

<svg
	class="node-icon {shown}"
	class:ghost
	width={size}
	height={size}
	viewBox="0 0 16 16"
	data-type={type}
	style:color={colour}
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
		color: var(--offer);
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
</style>
