<script>
	// One plane of an image, drawn in the page, with the objects of a label over it.
	// The pixels come from the server of the files, at a level of the pyramid that
	// fits the page. The user picks the plane, the channels and their ranges. The
	// rows of a plane are along y: OME-Zarr orders the axes of space z, y, x.
	import { getMinMaxValues, renderChunks } from 'ome-zarr.js';
	import { untrack } from 'svelte';
	import { sizeOf, levelFor, nearestLevel, matching, channelsOf, rgbOf, rangeOf, paintLabels, planeOf } from './planes.js';
	import { describe, plane } from './source.js';

	// `source`: the files of the dataset. `image`: the path of an image, or null for
	// a label alone. `label`: the path of a label to draw over it, or null. `stamp`
	// and `labelStamp`: texts that change when the data of the image and of the label
	// change. `look`: the plane, the level and the channels that the user chose, kept
	// by the panel so the larger view shows the same. `big`: the view has the room
	// of a dialog. `onfail`: a read failed.
	let {
		source,
		image = null,
		label = null,
		stamp = '',
		labelStamp = '',
		look = $bindable(),
		big = false,
		onfail = () => {}
	} = $props();

	let canvas = $state(null);
	let over = $state(null);
	let meta = $state.raw(null); // of the image, or of the label when it is alone
	let zoom = $state(1);
	let limits = $state.raw({}); // the least and the most of the plane, for each channel that shows
	let objects = $state(null);
	let reading = $state(0);
	let error = $state(null);

	const main = $derived(image ?? label);
	const mainStamp = $derived(image ? stamp : labelStamp);
	const level = $derived(meta ? Math.min(look.level, meta.shapes.length - 1) : 0);
	const count = (name) => (meta ? sizeOf(meta.axes, meta.shapes[level], name) : 1);
	const planes = $derived(count('z'));
	const times = $derived(count('t'));
	const width = $derived(count('x'));
	const height = $derived(count('y'));

	function failed(reason) {
		error = reason?.message || String(reason);
		onfail(reason);
	}

	// The node of the view: read what it is, and start from its middle plane.
	let ticket = 0;
	$effect(() => {
		const [from, path, mark, alone] = [source, main, mainStamp, !image];
		const mine = ++ticket;
		meta = null;
		error = null;
		objects = null;
		describe(from, path, mark).then((found) => {
			if (mine !== ticket) return;
			// What the user chose for this node stays; a new node starts from its middle.
			const key = `${path} ${alone}`;
			if (look.key !== key) {
				look.level = levelFor(found.axes, found.shapes);
				const deep = sizeOf(found.axes, found.shapes[look.level], 'z');
				const middle = found.omero?.rdefs?.defaultZ;
				look.z = Number.isInteger(middle) && middle >= 0 && middle < deep ? middle : Math.floor(deep / 2);
				look.t = 0;
				look.channels = alone ? [] : channelsOf(found.omero, sizeOf(found.axes, found.shapes[0], 'c'));
				look.key = key;
			}
			zoom = 1;
			meta = found;
		}, (reason) => mine === ticket && failed(reason));
	});

	// A level with fewer planes: stay inside it.
	$effect(() => {
		if (!meta) return;
		if (look.z > planes - 1) look.z = planes - 1;
		if (look.t > times - 1) look.t = times - 1;
	});

	const busy = (work) => {
		untrack(() => reading++);
		return work().finally(() => reading--);
	};

	// The plane of the image. Only the last request draws.
	let imageTicket = 0;
	$effect(() => {
		const found = meta;
		const [at, deep, time] = [level, look.z, look.t];
		// The channels that show, each with its place in the array. A label alone has none.
		const shown = $state
			.snapshot(look.channels)
			.map((one, index) => ({ ...one, index }))
			.filter((one) => one.active);
		if (!found || !canvas) return;
		const mine = ++imageTicket;
		const array = found.arrays[at];
		busy(async () => {
			const read = await Promise.all(
				shown.map((one) => plane(array, planeOf(found.axes, array.shape, { z: deep, t: time, c: one.index })))
			);
			if (mine !== imageTicket || !canvas) return;
			const context = canvas.getContext('2d');
			canvas.width = sizeOf(found.axes, array.shape, 'x');
			canvas.height = sizeOf(found.axes, array.shape, 'y');
			const seen = {};
			if (read.length) {
				const ranges = read.map((one, index) => {
					seen[shown[index].index] = getMinMaxValues(one);
					return rangeOf(shown[index], ...seen[shown[index].index]);
				});
				// Each channel in its colour, one added to the other.
				const colours = shown.map((one) => rgbOf(one.color));
				const drawn = renderChunks(read, ranges, colours, undefined, undefined, false, { rowDim: 0, colDim: 1 });
				context.putImageData(new ImageData(drawn, canvas.width, canvas.height), 0, 0);
			} else {
				context.fillRect(0, 0, canvas.width, canvas.height); // no channel shows: black
			}
			limits = seen;
			canvas.dataset.drawn = `${at}/${deep}/${time}`;
			error = null;
		}).catch((reason) => mine === imageTicket && failed(reason));
	});

	// The objects of the label, over the plane.
	let labelTicket = 0;
	$effect(() => {
		const found = meta;
		const [from, at, deep, time, path, mark, alone] = [source, level, look.z, look.t, label, labelStamp, !image];
		if (!found || !over) return;
		const mine = ++labelTicket;
		if (!path) {
			over.width = over.height = 1;
			objects = null;
			delete over.dataset.drawn;
			return;
		}
		busy(async () => {
			const shape = found.shapes[at];
			const about = alone ? found : await describe(from, path, mark);
			// The level of the label that is nearest to the level of the image.
			const mineAt = alone ? at : nearestLevel(about.axes, about.shapes, sizeOf(found.axes, shape, 'x'));
			const array = about.arrays[mineAt];
			const where = planeOf(about.axes, array.shape, {
				z: matching(deep, sizeOf(found.axes, shape, 'z'), sizeOf(about.axes, array.shape, 'z')),
				t: matching(time, sizeOf(found.axes, shape, 't'), sizeOf(about.axes, array.shape, 't'))
			});
			const read = await plane(array, where);
			if (mine !== labelTicket || !over) return;
			const [rows, columns] = read.shape;
			const painted = paintLabels(read.data);
			over.width = columns;
			over.height = rows;
			over.getContext('2d').putImageData(new ImageData(painted.pixels, columns, rows), 0, 0);
			over.dataset.drawn = `${mineAt}/${where.filter((one) => one !== null).join('/')}`;
			objects = painted.objects;
			error = null;
		}).catch((reason) => mine === labelTicket && failed(reason));
	});

	const number = (text) => (text.trim() === '' || !Number.isFinite(Number(text)) ? null : Number(text));
	const sizeText = (shape) => `${sizeOf(meta.axes, shape, 'x')} × ${sizeOf(meta.axes, shape, 'y')}`;
</script>

<div class="view" class:big data-testid="image-view">
	{#if error}
		<div class="notice small" data-testid="viewer-error">The viewer cannot read this node: {error}</div>
	{/if}
	<div class="stage" style:--ratio={width / height} style:--zoom={zoom}>
		<div class="sheet">
			<canvas bind:this={canvas} role="img" aria-label="one plane of {main}" data-testid="viewer-canvas"></canvas>
			<canvas bind:this={over} class="over" aria-hidden="true" style:opacity={label ? look.opacity : 0} data-testid="viewer-labels"
			></canvas>
		</div>
	</div>
	{#if meta}
		<div class="row small controls">
			{#if planes > 1}
				<label class="row slide"
					><span class="muted">z</span>
					<input type="range" min="0" max={planes - 1} bind:value={look.z} aria-label="the plane in z" />
					<span class="muted count">{look.z + 1}/{planes}</span></label
				>
			{/if}
			{#if times > 1}
				<label class="row slide"
					><span class="muted">t</span>
					<input type="range" min="0" max={times - 1} bind:value={look.t} aria-label="the time point" />
					<span class="muted count">{look.t + 1}/{times}</span></label
				>
			{/if}
			<span class="grow"></span>
			{#if reading > 0}<span class="muted">reading…</span>{/if}
			{#if meta.shapes.length > 1}
				<select bind:value={look.level} aria-label="the level of the pyramid" title="how many pixels the page reads">
					{#each meta.shapes as shape, at}<option value={at}>{sizeText(shape)}</option>{/each}
				</select>
			{:else}
				<span class="muted">{sizeText(meta.shapes[0])}</span>
			{/if}
			<span class="zoom">
				<button class="quiet" aria-label="smaller" disabled={zoom <= 1} onclick={() => (zoom = Math.max(1, zoom / 2))}>−</button>
				<span class="muted count">{zoom}×</span>
				<button class="quiet" aria-label="larger" disabled={zoom >= 16} onclick={() => (zoom = zoom * 2)}>+</button>
			</span>
		</div>
		{#each look.channels as channel, at}
			<div class="row small channel" data-testid="viewer-channel">
				<input type="checkbox" bind:checked={channel.active} aria-label="show {channel.label}" />
				<span class="swatch" style:background="#{channel.color}"></span>
				<span class="name" title={channel.label}>{channel.label}</span>
				<span class="grow"></span>
				<input
					class="limit"
					value={channel.start ?? ''}
					placeholder={limits[at]?.[0] ?? 'least'}
					aria-label="the value that is black, for {channel.label}"
					title="the value that is black. Empty: the least of the plane, which it shows"
					onchange={(event) => (look.channels[at].start = number(event.target.value))}
				/>
				<span class="muted">–</span>
				<input
					class="limit"
					value={channel.end ?? ''}
					placeholder={limits[at]?.[1] ?? 'most'}
					aria-label="the value that is the full colour, for {channel.label}"
					title="the value that is the full colour. Empty: the most of the plane, which it shows"
					onchange={(event) => (look.channels[at].end = number(event.target.value))}
				/>
			</div>
		{/each}
		{#if label}
			<label class="row small slide"
				><span class="muted">objects</span>
				<input type="range" min="0" max="1" step="0.05" bind:value={look.opacity} aria-label="how much the objects cover the image" />
				{#if objects !== null}<span class="muted" data-testid="viewer-objects">{objects} in this plane</span>{/if}
			</label>
		{/if}
	{:else if !error}
		<div class="muted small">The viewer reads the node…</div>
	{/if}
</div>

<style>
	.view {
		display: flex;
		flex-direction: column;
		gap: 5px;
		min-width: 0;
		--most: min(300px, 34vh); /* the height of the picture, at most */
	}
	.view.big {
		--most: 68vh;
	}
	.stage {
		background: #000;
		border-radius: 4px;
		overflow: auto;
		max-height: var(--most);
	}
	/* The whole picture fits the stage; a zoom makes it larger, and the stage scrolls. */
	.sheet {
		position: relative;
		margin: 0 auto;
		width: calc(var(--zoom) * min(100%, var(--most) * var(--ratio)));
	}
	canvas {
		display: block;
		width: 100%;
		image-rendering: pixelated;
	}
	.over {
		position: absolute;
		inset: 0;
		height: 100%;
		pointer-events: none;
	}
	.controls {
		flex-wrap: wrap;
	}
	.slide {
		flex-wrap: nowrap;
		gap: 4px;
	}
	.slide input {
		width: 110px;
	}
	.count {
		min-width: 26px;
		text-align: center;
		font-variant-numeric: tabular-nums;
	}
	.zoom {
		display: inline-flex;
		align-items: center;
	}
	.channel {
		flex-wrap: nowrap;
		gap: 5px;
	}
	.swatch {
		width: 10px;
		height: 10px;
		border-radius: 50%;
		border: 1px solid var(--line);
		flex: none;
	}
	.name {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.limit {
		width: 64px;
		font-size: 12px;
		padding: 1px 4px;
	}
</style>
