<script>
	// How a task package gets an environment. The application installs none: this
	// part says what a user does in a terminal, and shows what the application sees.
	import { reloadEnvironments } from '../stores/packages.svelte.js';
	import { page } from '../stores/page.svelte.js';
	import { sourceWords } from './packages.js';
	import { TASKS } from '../words.js';

	let { status } = $props();
</script>

<section class="card panel" data-testid="install-help">
	<h2>{TASKS.installLink}</h2>
	<p>{TASKS.installIntro}</p>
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
			<b>{TASKS.reload}.</b>
			{#if status.reload}
				<button disabled={Boolean(page.working)} onclick={reloadEnvironments}>↻ {TASKS.reloadNow}</button>
			{:else}
				{TASKS.restart}
			{/if}
			The package is then under “{TASKS.found}”, with a button to register it.
		</li>
	</ol>
	<p class="muted">
		A package with no environment of its own runs in the default environment. A job always starts the harness of the
		default environment, with the folder <span class="mono">bin</span> of its package first on the path.
	</p>

	<div class="cap">{TASKS.seesNow}</div>
	<table>
		<tbody>
			<tr>
				<td>{TASKS.defaultEnvironment}</td>
				<td class="mono">{status.default.bin}</td>
				<td>{#if !status.default.exists}<span class="chip refuse">{TASKS.doesNotExist}</span>{/if}</td>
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
					<td><span class="mono">{one.command}</span> <span class="muted small">{TASKS.notRegistered}</span></td>
					<td class="mono">{one.bin}</td>
					<td class="muted small">{one.environment === 'own' ? TASKS.ownEnvironment : TASKS.defaultEnvironment}</td>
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
