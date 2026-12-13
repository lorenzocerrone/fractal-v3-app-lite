<script>
	// The button of the agent in the top bar (step A1, boards S and T10), there only
	// when an agent did something in the project on the page. It says what the agent
	// does now, in a few words: it waits for the choice of the person, a run of its own
	// goes on, else its last action and when. It opens the list of what the agent did,
	// the newest first, each line with a link to what it made: the run, the changes of
	// a version, the comparison. The list is what the page saw and what the server
	// keeps (`activity.svelte.js`): after a reload, the runs, the versions, the
	// comparisons and the last write of the workflow (step A3). A new action is said in
	// the status line (`agent/said.js`).
	import LinkButton from '../run/LinkButton.svelte';
	import { page } from '../stores/page.svelte.js';
	import { history } from '../stores/runs.svelte.js';
	import { select, openRun } from '../stores/selection.svelte.js';
	import { asks } from '../versions/store.svelte.js';
	import { showChanges, when } from '../versions/versions.js';
	import { AGENT, ASKS, CHANGES, RUNS } from '../words.js';
	import { log } from './activity.svelte.js';
	import AgentMark from './AgentMark.svelte';
	import { nowOf } from './words.js';

	let open = $state(false);
	let root = $state(null);
	let button = $state(null);

	const now = $derived(page.name ? nowOf(history.runs, asks.open) : null);
	const lines = $derived(page.name ? log() : []);
	const last = $derived(lines[0] ?? null);
	const name = $derived(now?.author ?? last?.author ?? null);
	const doing = $derived(now ? now.text : last ? [last.text, when(last.time)].filter(Boolean).join(' · ') : '');

	$effect(() => {
		if (!name) open = false;
	});

	// What a link of the list shows, and its word.
	const LINKS = {
		run: { word: (link) => RUNS.run(link.number), title: AGENT.runTitle },
		changes: { word: () => CHANGES.title, title: AGENT.changesTitle },
		comparison: { word: () => ASKS.open, title: AGENT.comparisonTitle }
	};
	// The link leaves the list, which closes: the focus goes back to the button.
	function go(link) {
		open = false;
		button?.focus();
		if (link.show === 'run') openRun(link.id, { link: true });
		else if (link.show === 'changes') select(showChanges(link.id), { link: true });
		else if (link.show === 'comparison') select({ show: 'comparison', comparison: link.id }, { link: true });
		else select({ show: 'history' }, { link: true });
	}

	// A press of the pointer outside closes the list, and not a click: a viewer of a
	// comparison (vizarr) clicks its own buttons from its code as it loads, and such a
	// click would close the list that the person just opened.
	function outside(event) {
		if (open && root && !root.contains(event.target)) open = false;
	}
	// The focus went to another control, outside the list and the button (Tab): the
	// list closes. A focus that goes nowhere (a click on the words of a line) keeps it
	// open; a press outside closes it (`outside`).
	function left(event) {
		if (open && root && event.relatedTarget && !root.contains(event.relatedTarget)) open = false;
	}
	function escape(event) {
		if (!open || event.key !== 'Escape') return;
		open = false;
		button?.focus();
	}
</script>

<svelte:window onpointerdown={outside} onkeydown={escape} />

{#if name && page.name}
	<div class="agent" bind:this={root} onfocusout={left}>
		<button
			bind:this={button}
			class="toggle"
			aria-expanded={open}
			title={AGENT.buttonTitle(name)}
			data-testid="agent-button"
			data-state={now?.kind ?? 'done'}
			data-action={last?.action ?? null}
			data-count={lines.length}
			onclick={() => (open = !open)}
		>
			<AgentMark {name} />
			<span class="doing" title={now ? null : last?.title || null} data-testid="agent-doing">{doing}</span>
			<span class="caret" aria-hidden="true">▾</span>
		</button>
		{#if open}
			<div class="panel" role="region" aria-label={AGENT.listLabel(name)} data-testid="agent-list">
				<div class="head">
					<AgentMark {name} />
					<span class="muted">{AGENT.actions(lines.length)}</span>
					<span class="grow"></span>
					<LinkButton title={AGENT.historyTitle} data-testid="agent-history" onclick={() => go({ show: 'history' })}>{RUNS.history}</LinkButton>
				</div>
				<ol>
					{#if now}
						<li class="line" data-testid="agent-now" data-state={now.kind}>
							<span class="time now">{AGENT.now}</span>
							<span class="text">{now.text}</span>
							<LinkButton title={LINKS[now.link.show].title} onclick={() => go(now.link)}>{LINKS[now.link.show].word(now.link)}</LinkButton>
						</li>
					{/if}
					{#each lines as one (one.id)}
						<li class="line" data-testid="agent-line" data-action={one.action}>
							<span class="time">{when(one.time)}</span>
							<span class="text" title={one.title || null}
								>{#if one.author !== name}<AgentMark name={one.author} />{' '}{/if}{one.text}</span
							>
							{#if one.link}
								<LinkButton title={LINKS[one.link.show].title} data-testid="agent-open" onclick={() => go(one.link)}
									>{LINKS[one.link.show].word(one.link)}</LinkButton
								>
							{/if}
						</li>
					{/each}
				</ol>
			</div>
		{/if}
	</div>
{/if}

<style>
	/* The button gives way in a narrow window: its words are cut, and under 1000 px
	   they go, so that the mark and the caret are what is left. The Run button stays
	   whole. */
	.agent {
		position: relative;
		display: flex;
		flex: 0 4 auto;
		min-width: 0;
		max-width: 340px;
	}
	/* The button of an agent: its violet, pale, with the mark. */
	.toggle {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		max-width: 100%;
		overflow: hidden;
		min-width: 0;
		height: 32px;
		padding: 0 11px;
		border: 1.5px solid var(--agent);
		border-radius: var(--radius-sm);
		background: var(--agent-soft);
		color: var(--muted);
	}
	.toggle > :global(.agent-mark) {
		flex: none;
	}
	.doing {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	@media (max-width: 1000px) {
		.agent {
			min-width: auto;
		}
		.doing {
			display: none;
		}
	}
	.caret {
		flex: none;
	}
	/* Under 800 px the mark is what is left, so that the Run button stays whole. */
	@media (max-width: 800px) {
		.toggle {
			padding: 0 5px;
		}
		.caret {
			display: none;
		}
	}
	.panel {
		position: absolute;
		right: 0;
		top: calc(100% + 6px);
		z-index: 20;
		width: 430px;
		max-width: calc(100vw - 24px);
		max-height: 70vh;
		overflow: auto;
		padding: 4px 14px;
		border: 1px solid var(--edge);
		border-radius: var(--radius);
		background: var(--card);
		box-shadow: 0 12px 32px -10px rgb(29 34 48 / 35%);
	}
	.head {
		display: flex;
		align-items: center;
		gap: 10px;
		height: 36px;
	}
	ol {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.line {
		display: flex;
		align-items: center;
		gap: 10px;
		min-height: 30px;
		border-top: 1px solid var(--line);
	}
	.time {
		flex: none;
		min-width: 40px;
		color: var(--muted);
		font-variant-numeric: tabular-nums;
	}
	.time.now {
		color: var(--agent);
		font-weight: var(--weight-bold);
	}
	.text {
		flex: 1;
		min-width: 0;
	}
</style>
