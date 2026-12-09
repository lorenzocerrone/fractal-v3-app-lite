<script>
	// The images of a plate or of a well, small: one for each well of a plate, laid
	// out by row and column, or each image of one well. A click goes to the image.
	import { render } from 'ome-zarr.js';
	import { untrack } from 'svelte';
	import { nodeKey } from '../stores/query.js';
	import { select } from '../stores/selection.svelte.js';
	import { gridOf, imagesIn } from './planes.js';
	import { groupOf } from './source.js';

	// `source`: the files of the dataset. `node`: a plate or a well. `nodes`: the
	// nodes of the dataset.
	let { source, node, nodes, big = false, onfail = () => {} } = $props();

	const AT_ONCE = 4; // the images that the page reads at one time
	const MOST = 2600; // an image with no pyramid is read whole, up to this many pixels on a side
	const grid = $derived(node.type === 'plate' ? gridOf(nodes, node.path) : null);
	const images = $derived(node.type === 'plate' ? [...grid.cells.values()].map((one) => one.image).filter(Boolean) : imagesIn(nodes, node.path));
	const size = $derived(node.type === 'plate' ? (big ? 96 : 48) : big ? 256 : 128);
	// An image and the stamp of its data: new data of the image is a new picture.
	const keyOf = (image) => `${image.hash ?? ''} ${image.path}`;
	const wanted = $derived(images.map(keyOf).join('\n'));
	let pictures = $state({}); // the key of an image → its picture, or false when it cannot be read
	let holds = null; // the source and the size of the pictures that the view holds

	// Read the pictures a few at a time, in the order of the grid. During a run the
	// nodes change often: only an image that is new, or that has new data, is read.
	$effect(() => {
		wanted;
		const list = untrack(() => images).map((one) => ({ path: one.path, key: keyOf(one) }));
		const [from, pixels] = [source, size];
		const same = holds?.from === from && holds.pixels === pixels;
		const kept = untrack(() => pictures);
		const have = {};
		for (const one of list) if (same && kept[one.key]) have[one.key] = kept[one.key];
		holds = { from, pixels };
		pictures = have;
		let live = true;
		let next = 0;
		async function work() {
			while (live && next < list.length) {
				const one = list[next++];
				if (have[one.key]) continue;
				try {
					// The level of the pyramid that is nearest to this size, its middle plane.
					const picture = await render(await groupOf(from, one.path, one.key), pixels, { maxSize: MOST });
					if (live) pictures[one.key] = picture;
				} catch (reason) {
					if (!live) return;
					pictures[one.key] = false;
					onfail(reason);
				}
			}
		}
		for (let worker = 0; worker < AT_ONCE; worker++) work();
		return () => (live = false);
	});

	const open = (image) => select({ node: nodeKey(image) }, { link: true });
</script>

{#snippet picture(image, title)}
	<button class="cell" {title} data-testid="viewer-cell" data-path={image.path} onclick={() => open(image)}>
		{#if pictures[keyOf(image)]}
			<img src={pictures[keyOf(image)]} alt={title} />
		{:else if pictures[keyOf(image)] === false}
			<span class="muted small">?</span>
		{/if}
	</button>
{/snippet}

<div class="grid-view" data-testid="grid-view">
	{#if grid}
		{#if grid.rows.length === 0}
			<div class="muted small">The plate has no well yet.</div>
		{:else}
			<div class="plate" style:grid-template-columns="max-content repeat({grid.columns.length}, minmax(0, 1fr))">
				<span></span>
				{#each grid.columns as column}<span class="head muted">{column}</span>{/each}
				{#each grid.rows as row}
					<span class="head muted">{row}</span>
					{#each grid.columns as column}
						{@const cell = grid.cells.get(`${row}/${column}`)}
						{#if cell?.image}
							{@render picture(cell.image, `${row}${column}${cell.images > 1 ? ` · the first of ${cell.images} images` : ''}`)}
						{:else}
							<span class="cell none" title={cell ? `${row}${column}: no image yet` : ''}></span>
						{/if}
					{/each}
				{/each}
			</div>
		{/if}
	{:else if images.length === 0}
		<div class="muted small">The well has no image yet.</div>
	{:else}
		<div class="well">
			{#each images as image}{@render picture(image, image.path.split('/').at(-1))}{/each}
		</div>
	{/if}
	{#if images.length}
		<div class="muted small">{images.length} {images.length === 1 ? 'image' : 'images'} · a click opens one</div>
	{/if}
</div>

<style>
	.grid-view {
		display: flex;
		flex-direction: column;
		gap: 5px;
		min-width: 0;
	}
	.plate {
		display: grid;
		gap: 2px;
		align-items: center;
	}
	.well {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(96px, 1fr));
		gap: 4px;
	}
	.head {
		font-size: 10px;
		text-align: center;
		padding: 0 3px;
	}
	.cell {
		aspect-ratio: 1;
		padding: 0;
		border: 1px solid var(--line);
		border-radius: 2px;
		background: #000;
		overflow: hidden;
		display: flex;
		align-items: center;
		justify-content: center;
		min-width: 0;
	}
	button.cell {
		cursor: pointer;
	}
	button.cell:hover {
		border-color: var(--accent);
	}
	.cell.none {
		background: none;
		border-style: dashed;
	}
	img {
		width: 100%;
		height: 100%;
		object-fit: cover;
		image-rendering: pixelated;
		display: block;
	}
</style>
