<script>
	// What a task package says about one task: what it does, what each node argument
	// takes, and what each output is. The texts come from the manifest as they are.
	import Markdown from './Markdown.svelte';
	import { address } from './packages.js';

	// `reference`: the package and the version, for a line below the texts.
	// `link`: that line leads to the task in the Tasks page.
	let { task, reference = null, link = false } = $props();

	// What an argument takes, in words: the primary says that the task runs once per
	// node of it ("runs once per unit"), a secondary says its type.
	const accepts = (argument) =>
		[
			argument.primary
				? `runs once per ${argument.accepts.role || argument.accepts.type}`
				: argument.accepts.role && argument.accepts.role !== argument.accepts.type
					? `${argument.accepts.type}, role ${argument.accepts.role}`
					: argument.accepts.type,
			argument.many ? 'one or more' : '',
			argument.optional ? 'optional' : ''
		]
			.filter(Boolean)
			.join(' · ');
	const args = $derived([
		...(task.primary ? [[task.primary.name, { ...task.primary, primary: true }]] : []),
		...Object.entries(task.secondary || {})
	]);
	const article = (word) => `${'aeiou'.includes(word[0]) ? 'an' : 'a'} ${word}`;
	const outputs = $derived(Object.entries(task.outputs || {}));
	const made = (output) =>
		output.promise === 'exact'
			? output.path
				? `one node for a job, at ${output.path}`
				: 'one value for a job'
			: 'the task says which nodes when it runs';
</script>

<div class="doc" data-testid="task-doc">
	{#if task.description}<Markdown text={task.description} />{/if}
	{#if args.length}
		<dl>
			{#each args as [name, argument]}
				<dt><b>{name}</b> <span class="muted small">{accepts(argument)}</span></dt>
				<dd>{#if argument.description}<Markdown text={argument.description} />{/if}</dd>
			{/each}
		</dl>
	{/if}
	{#if outputs.length}
		<dl>
			{#each outputs as [name, output]}
				<dt><b>{name}</b> <span class="muted small">creates {article(output.type === 'auxiliary' && output.role ? output.role : output.type)}</span></dt>
				<dd>{output.description || ''} <span class="muted">{made(output)}</span></dd>
			{/each}
		</dl>
	{/if}
	{#if task.docs_info}<Markdown text={task.docs_info} />{/if}
	{#if task.docs_link}<a href={task.docs_link} target="_blank" rel="noreferrer noopener">{task.docs_link}</a>{/if}
	{#if reference}
		<div class="muted small">
			{#if link}
				<a href={address(reference.package, reference.version, task.name)} data-testid="task-link"
					>{reference.package} {reference.version}</a
				>
			{:else}
				{reference.package} {reference.version}
			{/if}
			· <span class="mono">{task.command}</span>
		</div>
	{/if}
</div>

<style>
	.doc {
		display: flex;
		flex-direction: column;
		gap: 8px;
		max-width: 720px;
	}
	dl {
		margin: 0;
		display: flex;
		flex-direction: column;
		gap: 2px;
	}
	dd {
		margin: 0 0 4px 0;
	}
</style>
