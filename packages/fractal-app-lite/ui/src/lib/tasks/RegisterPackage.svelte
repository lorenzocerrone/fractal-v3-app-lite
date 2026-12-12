<script>
	// Register a task package: the application reads its manifest, from a command of
	// an environment that prints it, or from the JSON itself. Nothing is installed.
	import { goto } from '$app/navigation';
	import { registerPackage } from '../stores/packages.svelte.js';
	import { page } from '../stores/page.svelte.js';
	import { address, panelAddress } from './packages.js';
	import { TASKS } from '../words.js';

	let { status = null } = $props();

	let command = $state('');
	let manifest = $state('');

	async function done(registered) {
		if (registered) await goto(address(registered.package, registered.version));
	}

	async function fromText() {
		let parsed;
		try {
			parsed = JSON.parse(manifest);
		} catch (error) {
			page.error = TASKS.notJson(error.message);
			return;
		}
		await done(await registerPackage({ manifest: parsed }));
	}
</script>

<section class="card panel" data-testid="register-package">
	<h2>{TASKS.registerOne}</h2>
	<p>{TASKS.registerIntro} <a href={panelAddress('install')}>{TASKS.howInstall}</a>.</p>
	<div class="cap">{TASKS.fromCommand}</div>
	<div class="muted small">
		{TASKS.fromCommandHelp} <span class="mono">&lt;command&gt; manifest</span>. {TASKS.fromCommandWhere}
	</div>
	<form
		class="row"
		onsubmit={async (event) => {
			event.preventDefault();
			await done(await registerPackage({ command: command.trim() }));
		}}
	>
		<input class="grow mono" aria-label={TASKS.commandLabel} placeholder="example-tasks" bind:value={command} />
		<button class="primary" disabled={!command.trim() || Boolean(page.working)}>{TASKS.register}</button>
	</form>
	{#if status?.found.length}
		<div class="muted small">
			{TASKS.foundHere}
			{#each status.found as one, index}{index ? ', ' : ''}<button class="link mono" onclick={() => (command = one.command)}
					>{one.command}</button
				>{/each}
		</div>
	{/if}
	<div class="cap">{TASKS.fromManifest}</div>
	<div class="muted small">{TASKS.fromManifestHelp}</div>
	<textarea
		rows="8"
		bind:value={manifest}
		spellcheck="false"
		aria-label={TASKS.manifestLabel}
		placeholder={'{"package": …, "version": …, "tasks": […]}'}
	></textarea>
	<div class="row">
		<button disabled={!manifest.trim() || Boolean(page.working)} onclick={fromText}>{TASKS.registerManifest}</button>
	</div>
</section>

<style>
	.panel {
		display: flex;
		flex-direction: column;
		gap: 8px;
		max-width: 760px;
	}
	p {
		margin: 0;
	}
	.cap {
		margin-top: 6px;
	}
	.link {
		border: none;
		background: none;
		padding: 0;
		color: var(--accent);
		cursor: pointer;
	}
</style>
