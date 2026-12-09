<script>
	// How a task package gets an environment. The application installs none: this
	// part says what a user does in a terminal, and shows what the application sees.
	import { reloadEnvironments } from '../stores/packages.svelte.js';
	import { page } from '../stores/page.svelte.js';
	import { sourceWords } from './packages.js';

	let { status } = $props();
</script>

<section class="card panel" data-testid="install-help">
	<h2>Install a task package</h2>
	<p>
		This application installs nothing. The tasks of a package run in an environment that exists before the application
		starts, and the application only reads where it is. An install from this page is planned, and it is not built.
	</p>
	<ol>
		<li>
			<b>Make the environment</b>, in a terminal. Here that is a pixi environment with the name of the package:
			<span class="mono">pixi install -e &lt;name&gt;</span>. Its folder <span class="mono">bin</span> holds a command with
			the name of the package, and <span class="mono">&lt;name&gt; manifest</span> prints the manifest.
		</li>
		<li>
			<b>Say where it is.</b> A pixi environment beside the default one is found by its name. For any other place, set
			<span class="mono">FRACTAL_LITE_TASK_ENVS</span> to a JSON object from the name of each package to the folder
			<span class="mono">bin</span> of its environment, and start the application again.
		</li>
		<li>
			<b>Read the environments again</b>
			{#if status.reload}
				<button disabled={Boolean(page.working)} onclick={reloadEnvironments}>↻ read them now</button>
			{:else}
				: start the application again.
			{/if}
			The package is then under "Found here, not registered", with a button to register it.
		</li>
	</ol>
	<p class="muted">
		A package with no environment of its own runs in the default environment. A job always starts the harness of the
		default environment, with the folder <span class="mono">bin</span> of its package first on the path.
	</p>

	<div class="cap">What the application sees now</div>
	<table>
		<tbody>
			<tr>
				<td>the default environment</td>
				<td class="mono">{status.default.bin}</td>
				<td>{#if !status.default.exists}<span class="chip refuse">does not exist</span>{/if}</td>
			</tr>
			{#each status.packages as one (one.package + ' ' + one.version)}
				<tr>
					<td>{one.package} {one.version}</td>
					<td class="mono">{one.environment.bin}</td>
					<td class="muted small">{sourceWords(one.environment.source)}</td>
				</tr>
			{/each}
			{#each status.found as one (one.bin + '/' + one.command)}
				<tr>
					<td><span class="mono">{one.command}</span> <span class="muted small">not registered</span></td>
					<td class="mono">{one.bin}</td>
					<td class="muted small">{one.environment === 'own' ? 'an environment of its own' : 'the default environment'}</td>
				</tr>
			{/each}
		</tbody>
	</table>
</section>

<style>
	.panel {
		display: flex;
		flex-direction: column;
		gap: 8px;
		max-width: 980px;
	}
	p,
	ol {
		margin: 0;
	}
	ol {
		padding-left: 20px;
		display: flex;
		flex-direction: column;
		gap: 6px;
	}
	table {
		border-collapse: collapse;
	}
	td {
		padding: 3px 12px 3px 0;
		vertical-align: top;
		border-top: 1px solid var(--line);
		border-bottom: none;
	}
	td:first-child {
		white-space: nowrap;
	}
	td.mono {
		overflow-wrap: anywhere;
	}
</style>
