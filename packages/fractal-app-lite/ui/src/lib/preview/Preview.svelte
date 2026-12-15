<script module>
	/** The types of node that have a preview: the small picture, or the first rows. */
	export const PICTURED = ['image', 'label'];

	/** Whether a node has a preview: a node with data, of a type that has one. */
	export const hasPreview = (node) =>
		Boolean(node) && !node.ghost && node.state !== 'no_data' && [...PICTURED, 'table'].includes(node.type);
</script>

<script>
	// The preview of a node: the small picture of an image or of a label, or the first
	// rows of a table. A box with its title and what it shows, for the node view
	// (boards T5 and T6) and for an output in the step editor (step 8 of the plan of
	// the centre pane). The page reads the data itself, through the data service:
	// `read.js`, which loads with the first preview.
	//
	// `node`: a node record with data (`hasPreview`). `parent`: the record that holds
	// it, for the image of a label. `dataset`: the name of the dataset.
	import { PREVIEW } from '../words.js';
	import { imageOfLabel } from './image.js';
	import Picture from './Picture.svelte';
	import TableRows from './TableRows.svelte';

	let { node, parent = null, dataset } = $props();

	let found = $state(null); // what the reader answered
	let error = $state(null);
	let reading = $state(true);
	let note = $state(''); // what the head says beside the title

	// The record of the node comes again at each refresh of the nodes: the preview
	// reads again only when its path, its kind or its image change.
	const path = $derived(node.path);
	const kind = $derived(PICTURED.includes(node.type) ? 'picture' : 'table');
	const image = $derived(imageOfLabel(node, parent));

	// The read starts after a short wait: the keys of the tree go through many nodes,
	// and only the one where they stop is read.
	const WAIT = 150;

	$effect(() => {
		const [name, where, under, what] = [dataset, path, image, kind];
		let gone = false;
		found = null;
		error = null;
		reading = true;
		note = '';
		new Promise((done) => setTimeout(done, WAIT))
			.then(() => (gone ? null : import('./read.js')))
			.then((read) =>
				!read ? null : what === 'picture' ? read.readPicture(name, where, under) : read.readTable(name, where)
			)
			.then((answer) => {
				if (!gone) found = answer;
			})
			.catch((reason) => {
				if (!gone) error = reason?.message || String(reason);
			})
			.finally(() => {
				if (!gone) reading = false;
			});
		return () => (gone = true);
	});

	// The state of the preview, for a test: reading, shown, large, format, failed.
	const state = $derived.by(() => {
		if (reading) return 'reading';
		if (error) return 'failed';
		if (kind === 'table') return found.read ? 'shown' : 'format';
		const main = found.label ?? found.image;
		return main?.large ? 'large' : 'shown';
	});
</script>

<section class="preview" data-testid="preview" data-kind={kind} data-state={state} aria-busy={reading}>
	<div class="head">
		<h3>{PREVIEW.title}</h3>
		<span class="grow"></span>
		<span class="muted note">{note}</span>
	</div>
	<div class="body">
		{#if reading}
			<p class="muted">{PREVIEW.reading}</p>
		{:else if error}
			<p class="muted">{PREVIEW.failed(error)}</p>
		{:else if kind === 'picture'}
			<Picture {found} label={node.type === 'label'} bind:note />
		{:else}
			<TableRows {found} bind:note />
		{/if}
	</div>
</section>

<style>
	.preview {
		display: flex;
		flex-direction: column;
		min-width: 0;
		border: 1px solid var(--line);
		border-radius: var(--radius);
		background: var(--card);
	}
	.head {
		display: flex;
		align-items: center;
		gap: 10px;
		height: 36px;
		padding: 0 14px;
		border-bottom: 1px solid var(--line);
	}
	.head h3 {
		font-size: var(--text-md);
		font-weight: var(--weight-title);
	}
	.note {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.body {
		display: flex;
		flex-direction: column;
		gap: 10px;
		padding: 12px 14px;
		min-width: 0;
	}
	p {
		margin: 0;
	}
</style>
