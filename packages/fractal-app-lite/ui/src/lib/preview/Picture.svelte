<script>
	// The small picture of an image or of a label: one plane of the coarsest level, in
	// greys. A label is drawn over its image, each object with its edge in the pale
	// petrol of the page (as the circles of board T5); "Image only" hides it. A level
	// that is too large is not read: the picture says so.
	//
	// `found`: `{ image, label }` of `read.js`. `label`: the node is a label. `note`:
	// what the head of the preview says, the channel and the level.
	import { Segmented } from '../ui/index.js';
	import { PREVIEW } from '../words.js';
	import { greys, outlines, rgbOf, factorOf, enlarge } from './image.js';

	let { found, label = false, note = $bindable('') } = $props();

	const image = $derived(found.image && !found.image.large ? found.image : null);
	const objects = $derived(found.label && !found.label.large ? found.label : null);
	const main = $derived(found.label ?? found.image);
	let shown = $state('labels');
	let under = $state(null); // the canvas of the image
	let over = $state(null); // the canvas of the label

	$effect(() => {
		const channel = image ? PREVIEW.channel(image.channel?.label) : null;
		note = main.large ? '' : [channel, PREVIEW.coarsest].filter(Boolean).join(' · ');
	});

	function paint(canvas, { width, height }, pixels) {
		canvas.width = width;
		canvas.height = height;
		canvas.getContext('2d').putImageData(new ImageData(pixels, width, height), 0, 0);
	}

	$effect(() => {
		if (under && image) paint(under, image.plane, greys(image.values, image.range));
	});
	$effect(() => {
		if (!over || !objects) return;
		const colour = rgbOf(getComputedStyle(over).getPropertyValue('--accent-soft'));
		if (!colour) return;
		const factor = factorOf(objects.plane);
		const [width, height] = [objects.plane.width * factor, objects.plane.height * factor];
		const values = enlarge(objects.values, objects.plane.width, objects.plane.height, factor);
		paint(over, { width, height }, outlines(values, width, height, colour));
	});

	const views = [
		{ value: 'labels', label: PREVIEW.labels },
		{ value: 'image', label: PREVIEW.imageOnly }
	];
</script>

{#if main.large}
	<p class="muted" data-testid="preview-large" data-width={main.plane.width} data-height={main.plane.height}>
		{PREVIEW.large(main.plane)}
	</p>
{:else}
	<div
		class="frame"
		style:--ratio={main.plane.width / main.plane.height}
		data-testid="preview-picture"
		data-width={main.plane.width}
		data-height={main.plane.height}
	>
		{#if image}<canvas role="img" aria-label={PREVIEW.pictureLabel} bind:this={under}></canvas>{/if}
		{#if objects}<canvas
				class="objects"
				class:hidden={image && shown === 'image'}
				role="img"
				aria-label={PREVIEW.objectsLabel}
				bind:this={over}
			></canvas>{/if}
	</div>
	<div class="foot">
		<span class="muted size">{PREVIEW.size(main.plane, main.full)}</span>
		<span class="grow"></span>
		{#if image && objects}
			<Segmented options={views} bind:value={shown} size="sm" label={PREVIEW.views} data-testid="preview-views" />
		{:else if label && !image}
			<span class="muted">{PREVIEW.alone}</span>
		{/if}
	</div>
{/if}

<style>
	p {
		margin: 0;
	}
	/* The picture keeps the shape of the plane: as wide as the box, and at most 400 px
	   high. The dark of an image with no signal is under a label alone. */
	.frame {
		position: relative;
		width: min(100%, calc(400px * var(--ratio)));
		aspect-ratio: var(--ratio);
		margin: 0 auto;
		border-radius: 4px;
		overflow: hidden;
		background: var(--ink);
	}
	canvas {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
	}
	.hidden {
		visibility: hidden;
	}
	.foot {
		display: flex;
		align-items: center;
		gap: 10px;
		min-height: 26px;
	}
	.size {
		font-variant-numeric: tabular-nums;
	}
</style>
