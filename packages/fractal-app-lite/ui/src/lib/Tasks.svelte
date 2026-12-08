<script>
	// The registered task packages, from their manifests.
	import { registerPackage } from './stores/actions.js';
	import { catalog } from './stores/catalog.svelte.js';
	import { page } from './stores/page.svelte.js';

	let command = $state('example-tasks');
	let manifest = $state('');
	let open = $state(null);

	const accepts = (argument) =>
		argument.accepts.type + (argument.accepts.role && argument.accepts.role !== argument.accepts.type ? ` (${argument.accepts.role})` : '');

	async function fromText() {
		let parsed;
		try {
			parsed = JSON.parse(manifest);
		} catch (error) {
			page.error = `the manifest is not JSON: ${error.message}`;
			return;
		}
		if (await registerPackage({ manifest: parsed })) manifest = '';
	}
</script>

<div class="layout">
	<div class="column">
		{#each catalog.packages as one}
			<section class="card">
				<div class="row">
					<h2>{one.package}</h2>
					<span class="chip">{one.version}</span>
					<span class="muted small">{one.tasks.length} tasks · {(one.scan_tasks || []).length} scan tasks</span>
				</div>
				{#each [...(one.scan_tasks || []).map((task) => [task, true]), ...one.tasks.map((task) => [task, false])] as [task, isScan]}
					{@const key = `${one.package}/${one.version}/${task.name}`}
					<div class="task">
						<div
							class="row head"
							role="button"
							tabindex="0"
							onclick={() => (open = open === key ? null : key)}
							onkeydown={(event) => event.key === 'Enter' && (open = open === key ? null : key)}
						>
							<span class="muted">{open === key ? '▾' : '▸'}</span>
							<b class="mono">{task.name}</b>
							{#if isScan}<span class="chip offer">scan task</span>{/if}
							<span class="chip">OME-Zarr {task.ome_zarr_version}</span>
							<span class="muted small about">{(task.description || '').split('\n')[0]}</span>
						</div>
						{#if open === key}
							<dl>
								<dt>command</dt>
								<dd class="mono">{task.command}</dd>
								{#if task.primary}
									<dt>primary</dt>
									<dd>
										<b>{task.primary.name}</b> · {accepts(task.primary)}{task.primary.writable ? ' · writable' : ''}
									</dd>
								{/if}
								{#each Object.entries(task.secondary || {}) as [name, argument]}
									<dt>secondary</dt>
									<dd>
										<b>{name}</b> · {accepts(argument)}{argument.many ? ' · many' : ''}{argument.optional ? ' · optional' : ''}{argument.writable ? ' · writable' : ''}
										{#if argument.default}<span class="muted"> · default {JSON.stringify(argument.default)}</span>{/if}
									</dd>
								{/each}
								{#each Object.entries(task.outputs || {}) as [name, output]}
									<dt>output</dt>
									<dd>
										<b>{name}</b> · {output.promise} · {output.type}
										{#if output.promise === 'exact'}
											<span class="mono"> · {output.name}{output.path ? ` at ${output.path}` : ''}{output.in ? ` in ${output.in}` : ''}</span>
										{/if}
									</dd>
								{/each}
								{#each Object.entries(task.parameters?.properties || {}) as [name, property]}
									<dt>parameter</dt>
									<dd>
										<b>{name}</b> · {property.type || 'any'}{(task.parameters.required || []).includes(name) ? ' · required' : ''}
										{#if property.default !== undefined}<span class="muted"> · default {JSON.stringify(property.default)}</span>{/if}
									</dd>
								{/each}
							</dl>
						{/if}
					</div>
				{/each}
			</section>
		{/each}
		{#if catalog.packages.length === 0}
			<section class="card muted">No task package is registered.</section>
		{/if}
	</div>

	<aside class="column">
		<section class="card">
			<h2>Register a task package</h2>
			<div class="muted small">
				From a command of the environment of the tasks that prints its manifest:
				<span class="mono">&lt;command&gt; manifest</span>.
			</div>
			<div class="row">
				<input class="grow" bind:value={command} />
				<button disabled={!command || Boolean(page.working)} onclick={() => registerPackage({ command })}
					>Register</button
				>
			</div>
			<div class="muted small">Or from the JSON of a manifest:</div>
			<textarea rows="8" bind:value={manifest} spellcheck="false" placeholder={'{"package": …, "version": …, "tasks": […]}'}></textarea>
			<div class="row"><button disabled={!manifest.trim() || Boolean(page.working)} onclick={fromText}>Register the manifest</button></div>
		</section>
	</aside>
</div>

<style>
	.layout {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 360px;
		gap: 16px;
		align-items: start;
	}
	.column,
	.card {
		display: flex;
		flex-direction: column;
		gap: 8px;
		min-width: 0;
	}
	.task {
		border-top: 1px solid var(--line);
		padding-top: 6px;
	}
	.head {
		cursor: pointer;
		flex-wrap: nowrap;
	}
	.about {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	dl {
		display: grid;
		grid-template-columns: max-content 1fr;
		gap: 3px 12px;
		margin: 6px 0 4px 18px;
	}
	dt {
		color: var(--muted);
	}
	dd {
		margin: 0;
	}
</style>
