<script>
	// One of the two viewers of a comparison: the image, with the label of one side
	// over it. vizarr is a React component of `@biongff/vizarr`: it loads here, on
	// the page of a comparison, and in the window of the viewer, and in no other page.
	//
	// `side`: the key of the side (`a`, `b`). `source`: the address of the image on
	// the server of the files, and `files` the address of the dataset there. `label`:
	// the name of the label to turn on, or null. `labelsOn`: false shows the image
	// alone. `cameras`: the cameras of the two viewers (`cameras.js`); this one tells
	// its camera there and takes the camera of both. A new `round` loads vizarr again.
	import { untrack } from 'svelte';
	import { COMPARE } from '$lib/words.js';

	let { dataset, image, side, source, files, label = null, labelsOn = true, cameras, round = 0, onerror = () => {} } = $props();

	let stage = $state(null);
	let shown = $state(null); // what came of the label: 'on', 'off' or 'missing'
	let camera = $state(null); // the camera that this viewer told last
	let handle = null;

	// What vizarr starts on, as one text. The page reads the comparison again when it
	// is chosen, and each value of this viewer then comes from a new object that holds
	// the same text: this one changes only when a text does, so vizarr starts again
	// for another image, label or address of the files, and for nothing else.
	const start = $derived(JSON.stringify([side, dataset, image, source, files, label]));

	// vizarr, in the box of this side. It starts again for each address of the files:
	// a new address is a new server.
	$effect(() => {
		const box = stage;
		void [start, round];
		const [key, name, node, where, base, wanted] = untrack(() => [side, dataset, image, source, files, label]);
		if (!box || !where) return;
		let gone = false;
		let mine = null;
		let leave = null;
		shown = null;
		camera = null;
		import('$lib/viewer/vizarr/mount.jsx')
			.then(({ viewer }) => {
				if (gone) return;
				mine = handle = viewer(box, {
					dataset: name,
					node,
					source: where,
					files: base,
					label: wanted,
					labelOn: untrack(() => labelsOn),
					menu: false,
					onLabel: (state) => (shown = state),
					onView: (view) => {
						camera = view;
						cameras.moved(key, view);
					}
				});
				leave = cameras.join(key, (view) => mine.update({ view }));
			})
			.catch((reason) => {
				if (!gone) onerror(reason);
			});
		return () => {
			gone = true;
			leave?.();
			mine?.unmount();
			if (handle === mine) handle = null;
		};
	});

	// The switch of the page: the label of this side over the image, or the image alone.
	$effect(() => {
		const on = labelsOn;
		untrack(() => handle?.update({ labelOn: on }));
	});

	// The person acts in this viewer: its camera is the camera of both from now on.
	const lead = () => cameras.lead(side);
</script>

<div class="viewer">
	{#if label === null}
		<p class="notice warn small" data-testid="compare-label-note">{COMPARE.labelElsewhere}</p>
	{:else if shown === 'missing'}
		<p class="notice warn small" data-testid="compare-label-note">{COMPARE.labelMissing}</p>
	{/if}
	<!-- vizarr places some of its parts on the whole window: `stage` is that window for it. -->
	<div
		class="stage"
		data-testid="compare-viewer"
		data-side={side}
		data-label={shown}
		data-camera={camera ? JSON.stringify({ target: camera.target, zoom: camera.zoom }) : null}
		bind:this={stage}
		onpointerdowncapture={lead}
		onwheelcapture={lead}
		onkeydowncapture={lead}
	></div>
</div>

<style>
	.viewer {
		flex: 1;
		min-height: 0;
		display: flex;
		flex-direction: column;
	}
	.notice {
		margin: 0;
		border-radius: 0;
	}
	.stage {
		flex: 1;
		min-height: 0;
		position: relative;
		overflow: hidden;
		background: #000; /* the black behind an image, as in the window of the viewer */
		/* A part of vizarr with `position: fixed` stays inside this box. */
		transform: translateZ(0);
	}
</style>
