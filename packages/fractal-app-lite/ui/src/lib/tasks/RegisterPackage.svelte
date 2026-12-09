<script>
	// Register a task package: the application reads its manifest, from a command of
	// an environment that prints it, or from the JSON itself. Nothing is installed.
	import { goto } from '$app/navigation';
	import { registerPackage } from '../stores/packages.svelte.js';
	import { page } from '../stores/page.svelte.js';
	import { address, panelAddress } from './packages.js';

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
			page.error = `the manifest is not JSON: ${error.message}`;
			return;
		}
		await done(await registerPackage({ manifest: parsed }));
	}
</script>

<section class="card panel" data-testid="register-package">
	<h2>Register a task package</h2>
	<p>
		The application reads the manifest of the package: its tasks, what each one takes and what it creates.
		It installs nothing. The tasks run in an environment that is there already, see
		<a href={panelAddress('install')}>how a package gets an environment</a>.
	</p>
	<div class="cap">From a command</div>
	<div class="muted small">
		The name of a command of an environment that prints the manifest:
		<span class="mono">&lt;command&gt; manifest</span>. The application looks in the default environment, and then in
		the one of each package.
	</div>
	<form
		class="row"
		onsubmit={async (event) => {
			event.preventDefault();
			await done(await registerPackage({ command: command.trim() }));
		}}
	>
		<input class="grow mono" aria-label="the command of the package" placeholder="example-tasks" bind:value={command} />
		<button class="primary" disabled={!command.trim() || Boolean(page.working)}>Register</button>
	</form>
	{#if status?.found.length}
		<div class="muted small">
			Found here and not registered:
			{#each status.found as one, index}{index ? ', ' : ''}<button class="link mono" onclick={() => (command = one.command)}
					>{one.command}</button
				>{/each}
		</div>
	{/if}
	<div class="cap">From a manifest</div>
	<div class="muted small">The JSON of a manifest. The command of each task must be a command of the environment of the package.</div>
	<textarea
		rows="8"
		bind:value={manifest}
		spellcheck="false"
		aria-label="the JSON of a manifest"
		placeholder={'{"package": …, "version": …, "tasks": […]}'}
	></textarea>
	<div class="row">
		<button disabled={!manifest.trim() || Boolean(page.working)} onclick={fromText}>Register the manifest</button>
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
