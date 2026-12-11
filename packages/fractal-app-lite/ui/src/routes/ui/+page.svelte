<script>
	// The shared pieces of the page in one sheet: the scale of the states, the icons
	// of the types, the colours of the steps, the type, and the controls. For the
	// people who build a pane, and for the tests of `lib/ui/`. No link leads here.
	import { StateChip, NodeIcon, StepChip, Segmented, Menu, STATES, ICON_TYPES } from '$lib/ui';

	const SAMPLE = { exists: 8, new: 8, rerun: 4, queued: 4, running: 2, blocked: 3, failed: 1, deleted: 2 };
	const STEPS = ['Convert', 'Segment nuclei', 'Measure', 'Well table', 'Project', 'Register', 'Smooth', 'Classify', 'QC'];

	let lens = $state('next');
	let method = $state('otsu');
	let chosen = $state('');
</script>

<div class="sheet" data-testid="ui-sheet">
	<h1 class="title big">The pieces of the page</h1>

	<section class="card">
		<h2>The states</h2>
		<p class="secondary small">One scale, the same in the chips, the tree, the graph and the plate.</p>
		<div class="row" data-testid="ui-states">
			{#each STATES as state (state)}
				<StateChip {state} count={SAMPLE[state]}>{state}</StateChip>
			{/each}
		</div>
		<div class="row">
			{#each STATES as state (state)}
				<StateChip {state} quiet>{state}</StateChip>
			{/each}
		</div>
	</section>

	<section class="card">
		<h2>The types of node</h2>
		<div class="row" data-testid="ui-icons">
			{#each [...ICON_TYPES, 'roi_table'] as type (type)}
				<span class="row"><NodeIcon {type} size={16} title={type} />{type}</span>
			{/each}
		</div>
		<div class="row">
			{#each ICON_TYPES as type (type)}
				<span class="row"><NodeIcon {type} size={16} ghost />{type}, not yet</span>
			{/each}
		</div>
	</section>

	<section class="card">
		<h2>The steps</h2>
		<div class="row" data-testid="ui-steps">
			{#each STEPS as name, index (name)}
				<StepChip {name} {index} />
			{/each}
		</div>
	</section>

	<section class="card">
		<h2>The type</h2>
		<div class="title big">Segment nuclei</div>
		<div class="title">A title of a step</div>
		<div class="secondary">The text that explains it, one step quieter.</div>
		<div class="muted small">The text that can be skipped.</div>
		<div class="cap">A label over a group</div>
		<div class="row"><button class="primary big">Run</button><button>Scan raw data</button></div>
	</section>

	<section class="card">
		<h2>The controls</h2>
		<div class="row">
			<Segmented
				label="Show"
				bind:value={lens}
				data-testid="ui-segmented"
				options={[
					{ value: 'next', label: 'Next run' },
					{ value: 'in', label: 'Inputs' },
					{ value: 'out', label: 'Outputs' },
					{ value: 'run', label: 'Run 3', disabled: true }
				]}
			/>
			<span class="muted" data-testid="ui-segmented-value">{lens}</span>
			<Segmented
				label="Method"
				size="sm"
				bind:value={method}
				options={[
					{ value: 'otsu', label: 'otsu' },
					{ value: 'li', label: 'li' },
					{ value: 'manual', label: 'manual' }
				]}
			/>
		</div>
		<div class="row">
			<span>The workflow</span>
			<Menu
				label="More"
				data-testid="ui-menu"
				items={[
					{ label: 'Export…', testid: 'ui-menu-export', onselect: () => (chosen = 'export') },
					{ label: 'Import…', onselect: () => (chosen = 'import') },
					'-',
					{ label: 'Not now', disabled: true },
					{ label: 'Delete', danger: true, onselect: () => (chosen = 'delete') }
				]}
			/>
			<span class="muted" data-testid="ui-menu-chosen">{chosen}</span>
		</div>
	</section>
</div>

<style>
	section {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
</style>
