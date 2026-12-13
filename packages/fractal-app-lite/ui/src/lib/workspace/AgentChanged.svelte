<script>
	// The notice of a write of an agent (step A2, boards S and T10), in the step editor
	// and on the workflow view: the mark, what it changed and when, "See the changes"
	// (the Changes view, from the workflow before the write to the workflow of now),
	// "Take it back" when the caller gives it, and "Seen", which removes the notice.
	// `kind`: 'step', 'removed' (a step that it removed from the centre) or 'workflow'
	// (the last write, after a reload). `side`: the workflow before the write, as a
	// side of the changes, or null. `back`: the take back, or null. `refused`: { author }
	// when the server refused the last take back, or null. `seen`: the function of "Seen".
	// `away`: what takes the focus when the notice goes ("Seen", a take back that
	// worked), so that a keyboard does not start again from the top of the page.
	import LinkButton from '../run/LinkButton.svelte';
	import AgentMark from '../agent/AgentMark.svelte';
	import { select } from '../stores/selection.svelte.js';
	import { flow } from '../stores/workflow.svelte.js';
	import { showChanges, when } from '../versions/versions.js';
	import { AGENT_CHANGED } from '../words.js';

	let { name, time = null, text, title = '', kind, side = null, back = null, refused = null, seen, away = null } = $props();

	let taking = $state(false);
	async function takeBack() {
		if (taking) return;
		taking = true;
		const answer = await back();
		taking = false;
		if (answer?.state === 'taken') away?.();
	}
	function done() {
		seen();
		away?.();
	}
</script>

<section class="changed" aria-label={`${name} ${text}`} data-testid="agent-changed" data-kind={kind} data-author={name}>
	<AgentMark {name} />
	<span class="what" title={title || null} data-testid="agent-changed-what">{text}</span>
	{#if time}<span class="muted when">{when(time)}</span>{/if}
	<span class="gap" aria-hidden="true"></span>
	{#if side}
		<LinkButton title={AGENT_CHANGED.seeTitle} data-testid="agent-changed-see" onclick={() => select(showChanges(side), { link: true })}
			>{AGENT_CHANGED.see}</LinkButton
		>
	{/if}
	{#if back}
		<LinkButton
			title={flow.theirs ? AGENT_CHANGED.backHeld : AGENT_CHANGED.backTitle}
			disabled={taking || !!flow.theirs}
			data-testid="agent-changed-back"
			onclick={takeBack}>{AGENT_CHANGED.back}</LinkButton
		>
	{/if}
	<button title={AGENT_CHANGED.seenTitle} data-testid="agent-changed-seen" onclick={done}>{AGENT_CHANGED.seen}</button>
	{#if refused}
		<div class="notice warn refused" role="alert" data-testid="agent-changed-refused">{AGENT_CHANGED.refused(refused.author)}</div>
	{/if}
</section>

<style>
	/* The pale violet of an agent, as T10 draws it. */
	.changed {
		flex: none;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px 12px;
		min-height: 40px;
		box-sizing: border-box;
		padding: 4px 14px;
		border: 1px solid color-mix(in srgb, var(--agent) 33%, transparent);
		border-radius: var(--radius);
		background: var(--agent-soft);
	}
	.what {
		min-width: 0;
	}
	.when {
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
	}
	/* T10: the actions right after the words, a little apart. */
	.gap {
		width: 8px;
	}
	.refused {
		flex-basis: 100%;
		margin: 0 0 6px;
	}
</style>
