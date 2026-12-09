<script>
	// The task packages of the application, for every project: a list at the left,
	// and at the right the package of the address, or a part that adds one.
	import { page as route } from '$app/state';
	import { catalog } from '../stores/catalog.svelte.js';
	import { activity } from '../stores/activity.svelte.js';
	import { packages, readStatus } from '../stores/packages.svelte.js';
	import PackageList from './PackageList.svelte';
	import PackageDetail from './PackageDetail.svelte';
	import RegisterPackage from './RegisterPackage.svelte';
	import InstallHelp from './InstallHelp.svelte';
	import { chosen, panelAddress } from './packages.js';

	const name = $derived(route.params.package ?? null);
	const version = $derived(route.url.searchParams.get('version'));
	const task = $derived(route.url.searchParams.get('task'));
	const status = $derived(packages.status);
	// 'register' or 'install'. With nothing registered and no address, the page
	// starts on the part that registers.
	const panel = $derived.by(() => {
		const asked = route.url.searchParams.get('show');
		if (asked === 'register' || asked === 'install') return asked;
		return !name && status && status.packages.length === 0 ? 'register' : null;
	});
	// The package on the page: the one of the address, or the first one.
	const entry = $derived(
		!status || panel ? null : name ? chosen(status.packages, name, version) : (status.packages[0] ?? null)
	);
	const manifest = $derived(entry && chosen(catalog.packages, entry.package, entry.version));
	const lost = $derived(name && status && !panel && !entry ? chosen(status.missing, name, version) : null);

	// The status is as the server has it now: when the page comes here, when a run or
	// a request of a project starts or ends, and when the user comes back to the
	// window, for example from a terminal with a new environment.
	$effect(() => {
		activity.stamp;
		readStatus();
	});
	function seen() {
		if (document.visibilityState === 'visible') readStatus();
	}
</script>

<svelte:document onvisibilitychange={seen} />

<div class="sheet">
	<div class="row">
		<h2>Tasks</h2>
		<span class="muted small">the task packages that the application knows, for every project</span>
	</div>
	{#if status}
		<div class="layout">
			<PackageList {status} current={entry} {panel} />
			<div class="main">
				{#if panel === 'register'}
					<RegisterPackage {status} />
				{:else if panel === 'install'}
					<InstallHelp {status} />
				{:else if entry}
					{#key entry.package + ' ' + entry.version}
						<PackageDetail {entry} {manifest} open={task} />
					{/key}
				{:else if name}
					<section class="card" data-testid="no-package">
						<h2>{name} {version ?? ''}</h2>
						<div>No task package with this name{version ? ' and this version' : ''} is registered.</div>
						{#if lost}
							<div class="muted">
								The workflow of
								{#each lost.used_by as user, index}{index ? ', ' : ''}<a href="/projects/{encodeURIComponent(user.dataset)}">{user.title}</a
									>{/each}
								names it: a run of such a project is refused until the package is registered.
							</div>
						{/if}
						<div><a href={panelAddress('register')}>Register a task package</a></div>
					</section>
				{/if}
			</div>
		</div>
	{:else}
		<div class="muted">The page reads the task packages…</div>
	{/if}
</div>

<style>
	.layout {
		display: grid;
		grid-template-columns: minmax(240px, 320px) minmax(0, 1fr);
		gap: 16px;
		align-items: start;
	}
	.main {
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	@media (max-width: 760px) {
		.layout {
			grid-template-columns: minmax(0, 1fr);
		}
	}
</style>
