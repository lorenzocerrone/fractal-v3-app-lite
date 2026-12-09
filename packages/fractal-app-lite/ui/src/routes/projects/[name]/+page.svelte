<script>
	// One project: its workflow, its dataset and its runs, in one workspace.
	import { untrack } from 'svelte';
	import { page as route } from '$app/state';
	import { enter, leave } from '$lib/stores/live.js';
	import { page } from '$lib/stores/page.svelte.js';
	import { adopt, deselect } from '$lib/stores/selection.svelte.js';
	import { flow } from '$lib/stores/workflow.svelte.js';
	import Workspace from '$lib/workspace/Workspace.svelte';

	// The address names the project. The page leaves it when the address names
	// another one, and when the user goes to another place. A change of the
	// selection changes the address too, and not the name.
	const name = $derived(route.params.name);
	$effect(() => {
		const project = name;
		untrack(() => {
			adopt(route.url);
			enter(project);
		});
		return () => {
			leave();
			deselect();
		};
	});
</script>

{#if page.missing}
	<div class="sheet">
		<section class="card" data-testid="no-project">
			<h2>No project {page.missing}</h2>
			<p class="muted">The application knows no project with this name.</p>
			<a href="/projects">Go to the projects</a>
		</section>
	</div>
{:else if page.name && flow.draft}
	<Workspace />
{:else}
	<div class="sheet muted">Loading…</div>
{/if}
