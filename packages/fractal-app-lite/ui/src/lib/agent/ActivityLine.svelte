<script>
	// The activity line: what an agent did last in this project, in one line, and
	// the lines before it one click away. It is there only when an agent did
	// something: a project that only a person edits has no such line.
	import { agent } from './activity.svelte.js';
	import { clock } from '../words.js';

	let open = $state(false);
	const last = $derived(agent.lines.at(-1));
	const earlier = $derived(agent.lines.slice(0, -1).reverse());
</script>

{#if last}
	<div class="activity" data-testid="agent-activity" data-count={agent.lines.length}>
		<div class="row">
			<span class="mark" aria-hidden="true"></span>
			<span class="grow last" data-testid="agent-line" data-action={last.action} title={last.title || null}>
				<b>{last.author}</b>
				{last.text}
			</span>
			<span class="muted small">{clock(last.time)}</span>
			{#if earlier.length}
				<button class="quiet small" data-testid="agent-earlier" aria-expanded={open} onclick={() => (open = !open)}>
					{open ? 'Hide' : `${earlier.length} earlier`}
				</button>
			{/if}
		</div>
		{#if open && earlier.length}
			<ol data-testid="agent-lines">
				{#each earlier as one (one.id)}
					<li class="row" data-action={one.action} title={one.title || null}>
						<span class="grow"><b>{one.author}</b> {one.text}</span>
						<span class="muted small">{clock(one.time)}</span>
					</li>
				{/each}
			</ol>
		{/if}
	</div>
{/if}

<style>
	.activity {
		flex: none;
		padding: 5px 12px;
		border-bottom: 1px solid var(--line);
		background: var(--accent-soft);
		color: var(--ink);
		font-size: var(--text-md);
	}
	.row {
		gap: 8px;
		flex-wrap: nowrap;
	}
	.mark {
		flex: none;
		width: 7px;
		height: 7px;
		border-radius: 50%;
		background: var(--accent);
	}
	.last {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	ol {
		list-style: none;
		margin: 4px 0 0;
		padding: 4px 0 0 15px;
		border-top: 1px solid var(--line);
		max-height: 160px;
		overflow: auto;
		color: var(--ink-2);
	}
	li {
		padding: 1px 0;
	}
</style>
