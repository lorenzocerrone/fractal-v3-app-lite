<script>
	// The task packages of the place, in three groups: those that are registered,
	// with the state of their environment; those that the place holds and that are
	// not registered; and those that a workflow names and that are not here.
	import { goto } from '$app/navigation';
	import { registerPackage, reloadEnvironments } from '../stores/packages.svelte.js';
	import { page } from '../stores/page.svelte.js';
	import { address, panelAddress, stateOf, packageLine } from './packages.js';
	import { TASKS } from '../words.js';

	// `current`: the package on the page, or null. `panel`: 'register', 'install' or null.
	let { status, current = null, panel = null } = $props();

	const project = (name) => `/projects/${encodeURIComponent(name)}`;
	const on = (one) => current !== null && one.package === current.package && one.version === current.version;

	async function register(one) {
		const manifest = await registerPackage({ command: one.command });
		if (manifest) await goto(address(manifest.package, manifest.version));
	}
</script>

<nav class="list" data-testid="package-list" aria-label={TASKS.listLabel}>
	<div class="cap">{TASKS.registered}</div>
	{#each status.packages as one (one.package + ' ' + one.version)}
		{@const state = stateOf(one)}
		<a class="item" class:on={on(one)} href={address(one.package, one.version)} data-testid="package-row" data-state={one.environment.state}>
			<span class="row line">
				<b class="name">{one.package}</b>
				<span class="chip">{one.version}</span>
				<span class="grow"></span>
				{#if one.environment.state === 'ok'}
					<span class="dot" title={TASKS.ready}></span>
				{:else}
					<span class="chip {state.tone}" title={state.title}>{state.text}</span>
				{/if}
			</span>
			<span class="muted small">{packageLine(one)}</span>
		</a>
	{:else}
		<div class="muted empty">{TASKS.noneRegistered}</div>
	{/each}

	{#if status.found.length}
		<div class="cap" title={TASKS.foundTitle}>{TASKS.found}</div>
		{#each status.found as one (one.bin + '/' + one.command)}
			<div class="item" data-testid="found-package" data-environment={one.environment}>
				<span class="row line">
					<b class="name mono">{one.command}</b>
					<span class="grow"></span>
					<button disabled={Boolean(page.working)} onclick={() => register(one)}>{TASKS.register}</button>
				</span>
				<span class="muted small" title={one.bin}
					>{one.environment === 'own' ? TASKS.ownEnvironment : TASKS.defaultEnvironment}</span
				>
			</div>
		{/each}
	{/if}

	{#if status.missing.length}
		<div class="cap" title={TASKS.missingTitle}>{TASKS.missing}</div>
		{#each status.missing as one (one.package + ' ' + one.version)}
			<div class="item" data-testid="missing-package">
				<span class="row line">
					<b class="name">{one.package}</b>
					<span class="chip warn">{one.version}</span>
				</span>
				<span class="muted small"
					>{TASKS.usedIn} {#each one.used_by as user, index}{index ? ', ' : ''}<a href={project(user.dataset)}>{user.title}</a>{/each}</span
				>
			</div>
		{/each}
	{/if}

	<div class="cap">{TASKS.add}</div>
	<a class="item more" class:on={panel === 'register'} href={panelAddress('register')}>{TASKS.registerLink}</a>
	<a class="item more" class:on={panel === 'install'} href={panelAddress('install')}>{TASKS.installLink}</a>
	{#if status.reload}
		<button
			class="quiet again"
			disabled={Boolean(page.working)}
			title={TASKS.reloadTitle}
			onclick={reloadEnvironments}>↻ {TASKS.reload}</button
		>
	{/if}
</nav>

<style>
	.list {
		display: flex;
		flex-direction: column;
		gap: 4px;
		min-width: 0;
	}
	.cap {
		margin: 10px 0 2px;
	}
	.cap:first-child {
		margin-top: 0;
	}
	.item {
		display: flex;
		flex-direction: column;
		gap: 2px;
		padding: 6px 8px;
		border: 1px solid var(--line);
		border-radius: 6px;
		background: var(--card);
		color: inherit;
		text-decoration: none;
		min-width: 0;
	}
	a.item:hover {
		border-color: var(--accent);
	}
	.item.on {
		border-color: var(--accent);
		box-shadow: inset 3px 0 0 var(--accent);
	}
	.line {
		flex-wrap: nowrap;
		min-width: 0;
	}
	.name {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.dot {
		width: 8px;
		height: 8px;
		border-radius: 50%;
		background: var(--ok);
		flex: none;
	}
	.more {
		color: var(--accent);
	}
	.empty {
		padding: 6px 2px;
	}
	.again {
		align-self: flex-start;
	}
</style>
