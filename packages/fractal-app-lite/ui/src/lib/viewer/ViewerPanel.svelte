<script>
	// The viewer in the page, for the node of the detail: one plane of an image, the
	// objects of a label over its image, or the images of a plate or of a well. It
	// reads the files from a server that the runner starts: the application opens no
	// file of a dataset. napari stays, for all that this view does not do.
	import { data } from '../stores/data.svelte.js';
	import { filesOf } from '../stores/files.js';
	import { page } from '../stores/page.svelte.js';
	import Dialog from '../shell/Dialog.svelte';
	import GridView from './GridView.svelte';
	import ImageView from './ImageView.svelte';
	import { viewOf, labelsOf } from './planes.js';
	import { sourceOf } from './source.js';

	let { node } = $props();

	let source = $state.raw(null); // the files of the dataset, at the address that the application gave
	let error = $state(null);
	let big = $state(false);
	let overlay = $state(''); // the path of the label over an image, or '' for none
	// What the user chose in the view of an image. The panel keeps it, so the larger
	// view opens on the same plane, with the same channels.
	let look = $state({ key: null, level: 0, z: 0, t: 0, channels: [], opacity: 0.55 });
	let checked = null; // the address that the page asked about, after a read of it failed

	const view = $derived(viewOf(node));
	const byPath = (path) => data.nodes.find((one) => one.path === path && (one.id ?? null) === null);
	// A label is drawn over its image, when the image has its data.
	const parent = $derived(node.type === 'label' && node.parent ? byPath(node.parent.path) : null);
	const image = $derived(node.type === 'image' ? node : parent?.type === 'image' && parent.state !== 'no_data' ? parent : null);
	const labels = $derived(node.type === 'image' ? labelsOf(data.nodes, node.path) : []);
	const label = $derived(node.type === 'label' ? node : (labels.find((one) => one.path === overlay) ?? null));

	const refused = (reason) => (error = reason?.message || String(reason));

	$effect(() => {
		const name = page.name;
		if (!view.kind || !name) return;
		filesOf(name).then((files) => name === page.name && (source = sourceOf(files)), refused);
	});

	// The server of the files ends after a time with no request. A read that failed
	// asks the application one time for each address: a new address is a new server,
	// and the view reads again from it. The same address: the server is there, and
	// the view keeps the error of its read.
	function failed() {
		const [name, address] = [page.name, source?.url];
		if (!name || !address || checked === address) return;
		checked = address;
		filesOf(name, true).then((files) => name === page.name && files.url !== address && (source = sourceOf(files)), refused);
	}
</script>

{#snippet content(roomy)}
	{#if view.kind === 'image'}
		{#if labels.length}
			<label class="row small"
				><span class="muted">objects of</span>
				<select bind:value={overlay} data-testid="viewer-overlay" aria-label="the label over the image">
					<option value="">no label</option>
					{#each labels as one}<option value={one.path}>{one.name}</option>{/each}
				</select></label
			>
		{/if}
		<!-- New data of a node is a new hash: the view reads that node again. -->
		<ImageView
			{source}
			image={image?.path ?? null}
			label={label?.path ?? null}
			stamp={image?.hash ?? ''}
			labelStamp={label?.hash ?? ''}
			bind:look
			big={roomy}
			onfail={failed}
		/>
	{:else}
		<GridView {source} {node} nodes={data.nodes} big={roomy} onfail={failed} />
	{/if}
{/snippet}

{#if view.kind}
	<div class="panel" data-testid="viewer">
		{#if error}
			<div class="notice small" data-testid="viewer-error">No viewer in the page: {error}</div>
		{:else if source}
			{#if !big}
				{@render content(false)}
				<div class="row">
					<span class="grow"></span>
					<button class="quiet small" title="the same view, with the room of the window" onclick={() => (big = true)}>⤢ larger</button>
				</div>
			{:else}
				<div class="muted small">The view is in its own window.</div>
			{/if}
		{:else}
			<div class="muted small">The viewer starts…</div>
		{/if}
	</div>
	{#if big && source}
		<Dialog title={node.path} width={1180} testid="viewer-dialog" onclose={() => (big = false)}>
			{@render content(true)}
		</Dialog>
	{/if}
{:else if view.why}
	<div class="muted small" data-testid="viewer-none">{view.why}</div>
{/if}

<style>
	.panel {
		display: flex;
		flex-direction: column;
		gap: 5px;
		min-width: 0;
	}
</style>
