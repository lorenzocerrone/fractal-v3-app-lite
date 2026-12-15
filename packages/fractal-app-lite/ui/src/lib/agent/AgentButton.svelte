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
	//
	// At the foot of the list, the switch "Hands off" (step A6): while it is on, the
	// server refuses the writes and the runs of an agent, and the button says so in
	// place of the last action; what the agent does now still wins, as a run of its
	// own that goes on, which is not stopped. The flag is of the project: the button
	// is there while it is on, also when the page knows no action of an agent, so
	// that the person can set it off. Its change, here or in another window, is said
	// in a polite status region of its own.
	import { untrack } from 'svelte';
	import LinkButton from '../run/LinkButton.svelte';
	import { page } from '../stores/page.svelte.js';
	import { history } from '../stores/runs.svelte.js';
	import { select, openRun } from '../stores/selection.svelte.js';
	import { asks } from '../versions/store.svelte.js';
	import { showChanges, when } from '../versions/versions.js';
	import { AGENT, ASKS, CHANGES, HANDS_OFF, RUNS } from '../words.js';
	import { log } from './activity.svelte.js';
	import AgentMark from './AgentMark.svelte';
	import { nowOf } from './words.js';
	import { doingOf } from './handsOff.js';
	import { handsOff, isHandsOff, setHandsOff } from './handsOff.svelte.js';

	let open = $state(false);
	let root = $state(null);
	let button = $state(null);

	const now = $derived(page.name ? nowOf(history.runs, asks.open) : null);
	const lines = $derived(page.name ? log() : []);
	const last = $derived(lines[0] ?? null);
	const name = $derived(now?.author ?? last?.author ?? null);
	// Null while the page does not know it yet: it is off for the button until then.
	const heardHands = $derived(isHandsOff());
	const hands = $derived(heardHands === true);
	const doing = $derived(doingOf({ now, last, handsOff: hands, when }));
	// The focus is in the button or its list.
	let focused = $state(false);
	// The button is there when an agent did something, and while "Hands off" is on. A
	// list that is open stays, and so does the button while it has the focus, so that
	// the switch set off does not take the focus away: it goes when the focus leaves.
	const shown = $derived(Boolean(page.name && (name || hands || open || focused)));

	// Another project: the list is closed.
	$effect(() => {
		page.name;
		untrack(() => {
			open = false;
			focused = false;
		});
	});

	// The status region says a change of "Hands off" from a value that the page knew
	// to another, not the state that the page found when it entered the project.
	let said = $state('');
	let known = { name: null, on: null };
	$effect(() => {
		const on = heardHands;
		const project = page.name;
		untrack(() => {
			if (known.name === project && known.on !== null && on !== null && known.on !== on) said = on ? HANDS_OFF.on(name) : HANDS_OFF.off(name);
			if (known.name !== project) said = '';
			known = { name: project, on };
		});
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
		const away = !event.relatedTarget || !root?.contains(event.relatedTarget);
		if (away) focused = false;
		if (open && root && event.relatedTarget && !root.contains(event.relatedTarget)) open = false;
	}
	function escape(event) {
		if (!open || event.key !== 'Escape') return;
		open = false;
		button?.focus();
	}
</script>

<svelte:window onpointerdown={outside} onkeydown={escape} />

{#if page.name}
	<span class="said" role="status" aria-live="polite" data-testid="hands-off-said">{said}</span>
{/if}
{#if shown}
	<div class="agent" bind:this={root} onfocusin={() => (focused = true)} onfocusout={left}>
		<button
			bind:this={button}
			class="toggle"
			aria-expanded={open}
			title={doing.state === 'hands-off' ? HANDS_OFF.buttonTitle(name) : AGENT.buttonTitle(name ?? 'an agent')}
			data-testid="agent-button"
			data-state={doing.state}
			data-hands-off={hands}
			data-action={last?.action ?? null}
			data-count={lines.length}
			onclick={() => (open = !open)}
		>
			{#if name}<AgentMark {name} />{/if}
			<span class="doing" class:alone={!name} title={doing.state === 'done' ? last?.title || null : null} data-testid="agent-doing">{name ? doing.text : HANDS_OFF.label}</span>
			<span class="caret" aria-hidden="true">▾</span>
		</button>
		{#if open}
			<div class="panel" role="region" aria-label={AGENT.listLabel(name ?? 'an agent')} data-testid="agent-list">
				<div class="head">
					{#if name}<AgentMark {name} />{/if}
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
				<button
					type="button"
					class="hands-off"
					role="switch"
					aria-checked={hands}
					title={HANDS_OFF.title}
					aria-busy={handsOff.sending}
					data-testid="hands-off"
					data-state={hands ? 'on' : 'off'}
					onclick={() => setHandsOff(!hands)}
				>
					<span class="track" aria-hidden="true"><span class="knob"></span></span>
					<strong>{HANDS_OFF.label}</strong>
					<span class="muted">{HANDS_OFF.what(name)}</span>
				</button>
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
	/* With no mark (no action of an agent, "Hands off" on) the words are what says
	   the button: they stay in a narrow window. */
	.doing.alone {
		display: inline;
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
	/* The status region of "Hands off": read by a screen reader, not shown. */
	.said {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}
	/* "Hands off" at the foot of the list, on the band, as T10 draws it: the switch,
	   its name, and what it means in the soft ink. */
	.hands-off {
		display: flex;
		align-items: center;
		gap: 10px;
		width: calc(100% + 28px);
		min-height: 42px;
		margin: 0 -14px -4px;
		padding: 0 14px;
		border: none;
		border-top: 1px solid var(--line);
		border-radius: 0 0 var(--radius) var(--radius);
		background: var(--band);
		color: var(--ink);
		font: inherit;
		text-align: left;
	}
	/* Under the pointer the rule above stays: the switch says that it can be pressed. */
	.hands-off:hover {
		border-color: var(--line);
	}
	.hands-off:hover .track {
		box-shadow: 0 0 0 1px var(--muted);
	}
	.hands-off:focus-visible {
		outline-offset: -2px;
	}
	.hands-off strong {
		font-weight: var(--weight-bold);
	}
	.track {
		flex: none;
		display: inline-flex;
		width: 30px;
		height: 17px;
		padding: 2px;
		border-radius: 9px;
		background: var(--edge);
		box-sizing: border-box;
		transition: background 0.15s;
	}
	.knob {
		width: 13px;
		height: 13px;
		border-radius: 50%;
		background: var(--card);
		transition: transform 0.15s;
	}
	/* On: the violet of an agent, the knob at the right. */
	.hands-off[aria-checked='true'] .track {
		background: var(--agent);
	}
	.hands-off[aria-checked='true'] .knob {
		transform: translateX(13px);
	}
	@media (prefers-reduced-motion: reduce) {
		.track,
		.knob {
			transition: none;
		}
	}
</style>
