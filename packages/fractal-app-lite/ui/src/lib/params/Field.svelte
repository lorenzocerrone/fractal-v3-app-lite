<script>
	// One parameter of a task: its name, the widget of its schema, its description, and
	// a dot and "reset" when its value is not the default. A nested object is a group
	// of fields that folds, with JSON as the way out. Two cells of the grid of the
	// form: the name, and the field.
	//
	// The description is a tooltip beside the name; a form that only shows what a task
	// takes (`readonly`) keeps it in view. In the step editor, beside a parameter whose
	// value differs from the one of the last run of the step, the value of that run
	// ("Run 13 used 1200"), or of the run that goes on ("Run 14 · uses 1000"): the
	// editor gives it by the context `RUN_NOTES`, for the parameters of the step and
	// not for the fields inside a group.
	import { getContext } from 'svelte';
	import { Segmented } from '../ui/index.js';
	import { PARAMS, STEP_RUNS } from '../words.js';
	import { shape, widgetOf, range, limits, limitKeys, broken, unitOf, changed } from './schema.js';
	import { RUN_NOTES, valueText } from './notes.js';
	import About from './About.svelte';
	import Field from './Field.svelte';

	// `values`: the object that holds the value, changed in place. `root`: the schema
	// that holds `$defs`. `onchange(name)`: after each change. `cost`: the line of the
	// next run, under the field that changed last.
	// `nested`: a field inside a group.
	let { name, property, root, values, required = false, readonly = false, id, onchange, cost = '', costTitle = '', costJobs = null, nested = false } = $props();

	const runNotes = getContext(RUN_NOTES);
	const note = $derived(nested || readonly ? null : (runNotes?.(name) ?? null));
	// The note is said with the field, to a reader of the screen.
	const described = $derived(note ? `${id}-used` : null);
	const noteText = $derived.by(() => {
		if (!note) return '';
		const value = note.set ? valueText(note.value, PARAMS.none) : STEP_RUNS.theDefault;
		return note.kind === 'uses' ? STEP_RUNS.uses(note.run, value) : STEP_RUNS.used(note.run, value);
	});

	const shaped = $derived(shape(property, root));
	const widget = $derived(widgetOf(shaped));
	const value = $derived(values?.[name]);
	const hasDefault = $derived(Object.hasOwn(shaped, 'default'));
	const isChanged = $derived(!readonly && changed(value, shaped));
	const problem = $derived(value === undefined || value === null ? '' : broken(value, shaped));
	const limitText = $derived(limits(shaped));
	const unit = $derived(unitOf(shaped));
	// What an empty field means: the default, or none.
	const placeholder = $derived(
		value === null || shaped.default === null || (shaped.nullable && !hasDefault) ? PARAMS.none : hasDefault ? String(shaped.default) : ''
	);

	function put(next) {
		if (readonly) return;
		if (next === undefined) delete values[name];
		else values[name] = next;
		onchange?.(name);
	}

	// An empty field: "none" for a field that can be null and whose default is not,
	// the default otherwise. A required text stays an empty text.
	function empty() {
		if (shaped.nullable && hasDefault && shaped.default !== null) return put(null);
		if (required && widget === 'string') return put('');
		put(undefined);
	}

	function putText(text) {
		if (text === '') return empty();
		put(text);
	}

	function putNumber(text) {
		if (text.trim() === '') return empty();
		const number = Number(text);
		if (!Number.isNaN(number)) put(number);
	}

	let badJson = $state(false);
	function putJson(text) {
		if (text.trim() === '') {
			badJson = false;
			return empty();
		}
		try {
			const parsed = JSON.parse(text);
			badJson = false;
			put(parsed);
		} catch {
			// Not JSON yet: the value stays as it is.
			badJson = true;
		}
	}

	// A short enum: its options, and "none" when the value can be null.
	const options = $derived(
		widget === 'segmented'
			? [
					...(shaped.nullable ? [{ value: null, label: PARAMS.none, title: PARAMS.noneTitle, disabled: readonly }] : []),
					...shaped.enum.filter((one) => one !== null).map((one) => ({ value: one, label: String(one), disabled: readonly }))
				]
			: []
	);
	const shown = $derived(value === undefined ? shaped.default : value);

	// The slider: its ends and its step, and where its knob is with no value.
	const ends = $derived(widget === 'slider' ? range(shaped) : null);
	const knob = $derived(typeof shown === 'number' ? shown : ends?.min);

	// A group: its fields, the value of now or the default, and the way out to JSON.
	let open = $state(false);
	let asJson = $state(false);
	let fresh = $state({});
	const groupValues = $derived(value && typeof value === 'object' ? value : fresh);
	const groupDefaults = $derived(value === undefined && shaped.default && typeof shaped.default === 'object' ? shaped.default : null);
	const groupRequired = $derived(new Set(shaped.required || []));
	const groupSummary = $derived(
		Object.entries(shown && typeof shown === 'object' ? shown : {})
			.filter(([, one]) => one !== null && one !== undefined)
			.map(([key, one]) => `${key} ${typeof one === 'object' ? JSON.stringify(one) : one}`)
			.join(' · ') || PARAMS.none
	);
	const inner = (key, one) =>
		groupDefaults && Object.hasOwn(groupDefaults, key) ? { ...one, default: groupDefaults[key] } : one;

	function changedInside() {
		// The first change of a field of a group that has no value: the group takes one.
		if (!(value && typeof value === 'object')) {
			values[name] = $state.snapshot(fresh);
			fresh = {};
		}
		// A group with no field left is the default again, not an empty object, which
		// the schema takes and the task can refuse.
		if (Object.keys(values[name]).length === 0) delete values[name];
		onchange?.(name);
	}

	function reset() {
		badJson = false;
		put(undefined);
	}
</script>

<span class="name" class:differs={note}
	><label for={id} class:changed={isChanged}
		>{#if isChanged}<span class="dot" data-testid="param-changed" data-name={name} title={PARAMS.changed}></span>{/if}{name}{#if required}<span
				class="star">*</span
			>{/if}</label
	>{#if shaped.description && !readonly}<About text={shaped.description} label={STEP_RUNS.about(name)} {name} />{/if}</span
>
<div class="field" class:differs={note} data-testid="param" data-name={name} data-widget={widget}>
	<div class="row">
		{#if widget === 'boolean'}
			<input {id} aria-describedby={described} disabled={readonly} type="checkbox" checked={shown ?? false} onchange={(event) => put(event.target.checked)} />
		{:else if widget === 'segmented'}
			<Segmented
				{id}
				aria-describedby={described}
				size="sm"
				label={name}
				{options}
				value={shown}
				onchange={(next) => put(next)}
				data-testid="param-choice"
				data-name={name}
			/>
		{:else if widget === 'select'}
			<!-- A select gives a text: the value is the option of the schema with that
			     text, so that an option that is a number stays a number. -->
			<select
				{id}
				aria-describedby={described}
				disabled={readonly}
				value={value === undefined || value === null ? '' : String(value)}
				onchange={(event) =>
					event.target.value === ''
						? empty()
						: put(shaped.enum.find((option) => String(option) === event.target.value))}
			>
				{#if !required || shaped.nullable}<option value="">{hasDefault ? `${PARAMS.default}: ${placeholder}` : PARAMS.none}</option>{/if}
				{#each shaped.enum.filter((one) => one !== null) as option}<option>{option}</option>{/each}
			</select>
		{:else if widget === 'string'}
			<input {id} aria-describedby={described} disabled={readonly} value={value ?? ''} {placeholder} onchange={(event) => putText(event.target.value)} />
		{:else if widget === 'slider' || widget === 'number'}
			{#if widget === 'slider'}
				<input
					type="range"
					class="slider"
					class:unset={value === undefined || value === null}
					aria-label="{name}, slider"
					aria-describedby={described}
					data-testid="param-slider"
					data-name={name}
					disabled={readonly}
					min={ends.min}
					max={ends.max}
					step={ends.step}
					value={knob}
					oninput={(event) => put(Number(event.target.value))}
				/>
			{/if}
			<input
				{id}
				aria-describedby={described}
				class="number"
				disabled={readonly}
				type="number"
				step={shaped.type === 'integer' ? 1 : 'any'}
				value={value ?? ''}
				{placeholder}
				onchange={(event) => putNumber(event.target.value)}
			/>
			{#if unit}<span class="unit">{unit}</span>{/if}
		{:else if widget === 'group'}
			<button
				{id}
				aria-describedby={described}
				type="button"
				class="quiet fold"
				aria-expanded={open}
				data-testid="param-group"
				data-name={name}
				onclick={() => (open = !open)}><span class="caret" class:open>▸</span> <span class="summary">{groupSummary}</span></button
			>
		{:else}
			<input
				{id}
				aria-describedby={described}
				disabled={readonly}
				class="mono json"
				class:bad={badJson}
				value={value === undefined ? '' : JSON.stringify(value)}
				placeholder={hasDefault ? JSON.stringify(shaped.default) : 'JSON'}
				onchange={(event) => putJson(event.target.value)}
			/>
		{/if}
		{#if hasDefault && value === undefined && widget !== 'group'}
			<span class="muted small" data-testid="param-default" data-name={name} data-value={JSON.stringify(shaped.default)}
				>{PARAMS.default} {shaped.default === null ? PARAMS.none : JSON.stringify(shaped.default)}</span
			>
		{:else if readonly && required}
			<span class="muted small">{PARAMS.required}</span>
		{/if}
		{#if limitText}<span class="muted small" data-testid="param-limits" data-name={name} {...limitKeys(shaped)}>{limitText}</span>{/if}
		{#if problem}<span class="chip warn" data-testid="param-invalid" data-name={name} title={PARAMS.outOfRange}>{problem}</span>{/if}
		{#if isChanged}<button type="button" class="link small" data-testid="param-reset" data-name={name} title={PARAMS.resetTitle} onclick={reset}
				>{PARAMS.reset}</button
			>{/if}
		{#if note}<span
				id={described}
				class="used small"
				data-testid="param-used"
				data-name={name}
				data-run={note.run}
				data-kind={note.kind}
				data-value={note.set ? JSON.stringify(note.value) : null}
				title={STEP_RUNS.usedTitle}>{noteText}</span
			>{/if}
	</div>
	{#if shaped.description && readonly}<div class="about">{shaped.description}</div>{/if}
	{#if cost}<div class="cost" class:refused={costTitle} data-testid="next-run" data-name={name} data-jobs={costJobs} data-refused={costTitle ? 'true' : null} title={costTitle}>{cost}</div>{/if}
</div>
{#if widget === 'group' && open}
	<div class="group" data-testid="param-group-fields" data-name={name}>
		<div class="row tools">
			<span class="grow"></span>
			{#if !readonly}<button type="button" class="link small" aria-pressed={asJson} title={PARAMS.asJsonTitle} onclick={() => (asJson = !asJson)}
					>{asJson ? PARAMS.asFields : PARAMS.asJson}</button
				>{/if}
		</div>
		{#if asJson}
			<input
				id="{id}-json"
				class="mono json wide"
				class:bad={badJson}
				aria-label="{name}, JSON"
				value={value === undefined ? '' : JSON.stringify(value)}
				placeholder={hasDefault ? JSON.stringify(shaped.default) : 'JSON'}
				onchange={(event) => putJson(event.target.value)}
			/>
		{:else}
			<div class="form">
				{#each Object.entries(shaped.properties) as [key, one] (key)}
					<Field
						name={key}
						property={inner(key, one)}
						{root}
						values={groupValues}
						required={groupRequired.has(key)}
						{readonly}
						id="{id}-{key}"
						onchange={changedInside}
						nested
					/>
				{/each}
			</div>
		{/if}
	</div>
{/if}

<style>
	.name {
		align-self: start;
		display: inline-flex;
		align-items: center;
		gap: 6px;
		padding-top: 4px;
	}
	label {
		color: var(--ink-2);
		position: relative;
	}
	/* A value that differs from the one of the run: the pale petrol of a change, as a
	   band across the two cells of the row. */
	.differs {
		background: var(--accent-soft);
		box-shadow: 0 0 0 4px var(--accent-soft);
		border-radius: 2px;
	}
	.name.differs {
		align-self: stretch;
		box-shadow:
			0 0 0 4px var(--accent-soft),
			8px 0 0 4px var(--accent-soft);
	}
	.used {
		color: var(--ink-2);
		white-space: nowrap;
	}
	label.changed {
		color: var(--ink);
		font-weight: var(--weight-medium);
	}
	.dot {
		display: inline-block;
		width: 6px;
		height: 6px;
		border-radius: 50%;
		background: var(--accent);
		margin-right: 5px;
		vertical-align: middle;
	}
	.star {
		color: var(--refuse);
	}
	.field {
		min-width: 0;
	}
	.about {
		color: var(--muted);
		font-size: var(--text-sm);
		margin-top: 2px;
		max-width: 640px;
	}
	.cost {
		margin-top: 4px;
		font-size: var(--text-sm);
		color: var(--ink);
		font-weight: var(--weight-medium);
	}
	.cost.refused {
		color: var(--refuse);
	}
	.unit {
		color: var(--ink-2);
		font-size: var(--text-sm);
	}
	input:not([type='checkbox']):not([type='range']),
	select {
		width: 180px;
	}
	input.number {
		width: 110px;
	}
	input.wide {
		width: 100%;
		max-width: 480px;
	}
	.slider {
		width: 180px;
		accent-color: var(--accent);
	}
	.slider.unset {
		opacity: 0.5;
	}
	.bad {
		border-color: var(--refuse);
	}
	.link {
		border: none;
		background: none;
		padding: 0 2px;
		color: var(--ink);
		font-weight: var(--weight-bold);
		text-decoration: underline;
		text-decoration-color: var(--underline);
		text-underline-offset: 3px;
	}
	.link:hover:not(:disabled) {
		text-decoration-color: var(--ink);
	}
	.fold {
		padding: 1px 6px;
		max-width: 420px;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		text-align: left;
	}
	.caret {
		display: inline-block;
		transition: transform 0.1s;
		color: var(--muted);
	}
	.caret.open {
		transform: rotate(90deg);
	}
	.summary {
		color: var(--ink-2);
		font-family: var(--mono);
		font-size: var(--text-sm);
	}
	.group {
		grid-column: 1 / -1;
		margin: 0 0 4px 12px;
		padding: 2px 0 4px 10px;
		border-left: 2px solid var(--line);
	}
	.form {
		display: grid;
		grid-template-columns: max-content 1fr;
		gap: 6px 12px;
		align-items: start;
	}
</style>
