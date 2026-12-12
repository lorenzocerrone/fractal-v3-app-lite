# The demo: a plan for three days

Written 2026-12-11, after a brainstorm on the app as it runs today (the demo project,
scanned and run, each pane looked at). Revised the same day after an independent
review of the plan against the code: the fixes are in the text, and the cuts are in
"Later".

**Where it stands (2026-12-12).** P1–P5 and P7–P15 are merged. P17 (the demo
projects) is in pull request #26. P6 is retired: the demo is a show-and-tell, so it
has no script, and the plate, the thresholds and the fallback are in P17; what is
left of it is the checklist of D.
Next: P18, the rehearsal of the agent stories through MCP, then P16.

## Start here

**The goal.** In three working days, make the app as convincing as it can be in a
demo, and only with what we mean to build anyway: no mock that the real app would not
have.

**The audience.** Mostly biologists. So the plate, the images and the tables come
first, and the spec words stay out of the page.

**Decided with the user (2026-12-11):**

- The app stays an app for people. Agents drive the same app through the same API, and
  nothing of the UI gives way for them. No "smart" guesses in the page: the page
  shows what the engine predicts, and it does not try to predict what the user wants.
- The table explorer can be linked from the app.
- Claude Code is the agent of the demo, through an MCP server and a skill. The
  audience must see that Claude uses a tool that it was given, and does not make
  the workflow up as it goes.
- When no number says which result is better, the expert decides: the app shows two
  results side by side, and the person picks one.
- A workflow has named versions that the user can browse, and each version says
  whether a person or an agent made it (C5).
- Two vizarr viewers on one page are fast enough on a laptop, and can be shown on
  site.
- The cuts of the review are kept as later work, in "Later".

**Decided with the user (2026-12-12):**

- The demo is a show-and-tell, not a rehearsed performance: no script of five
  minutes, no fixed prompts, no recordings. A rough edge on the day is fine.
- The demo button of the app becomes a list of demo projects (P17). The synthetic
  blobs of `example-tasks` stay, as "Engine test", for the engine only: with the real
  tasks there, they show a biologist nothing. Templates of workflows come later.

## What the brainstorm found

The predictive side of v3 works and is the strong point: the Run button says how
many jobs a run starts, and the tree shows the nodes that a run will create before
they exist. Three things hide it.

1. **The text is in the words of the specification.** "has not probed", "closed",
   "candidates", "primary · auxiliary", "refused cs.", "the counts are not final: a
   step that a selection names is not closed". Lowercase sentences where a label
   would do.
2. **No visual hierarchy.** The three panes have the same small grey text and the
   same weight. The editor in the middle is mostly white space.
3. **The editor of a step is a query builder.** A binding of Measure reads
   `related to ▾ image ▾ / derived from ▾ segment · label × + ▾ 1 → 1 ×8`. The
   parameters are 180 px text fields, with the description only in a tooltip, and a
   nested model or an optional number is JSON.

## The demo story, about five minutes

Everything below serves this story. What the story does not show waits.

1. **The plate.** A biologist creates the demo project "Nuclei of cardiomyocytes"
   (P17): a plate of 8 wells made from a real DAPI image, with a control and three
   doses of a compound in each row. The dataset is a plate grid. "Scan raw data", and the wells show what the next run will create.
2. **A person edits.** The editor of the segmentation reads as sentences: "runs once
   per image from Convert", and an example pair of nodes. The threshold is a number
   field with its description, not JSON. After a change, beside the field: "Next run:
   8 Segment nuclei, then 8 Measure and 1 Plate table; Convert is kept". Run: the boxes
   of the graph fill, the wells of the plate fill. "Explore results" opens the
   explorer on the table of measurements.
3. **Claude builds a workflow.** In Claude Code beside the app: "segment the nuclei
   on the DAPI channel and measure their intensity in every well". Claude lists the
   tasks, writes the workflow, previews it, reads the reasons, and fixes it. The
   steps appear in the page as Claude writes them, and the activity line of the page
   says what Claude wrote and what its previews found. The person presses Run.
4. **Claude asks the expert.** "Which threshold works best?" Claude saves the version
   "before the trials", adds two trial segmentations limited to one well, runs only
   those, and asks the person to compare. The app offers the comparison: the same
   image, the two labels side by side, the cameras together. The person picks one.
   Claude restores "before the trials" with the chosen threshold, saved as the
   version "chosen", by the person's choice. The Run button says that the nodes of
   the trials go, and the run of the plate follows. The versions show the story:
   "before the trials" and "trial" by Claude, "chosen" after the person's pick.

The thresholds are raw intensities, not fractions. On the cardiomyocytes, the
automatic threshold (none, Otsu) gives nuclei per well that fall with the dose (639,
564, 429, 299 in a row), 400 merges the nuclei that touch and turns the pattern
around, and 1200 breaks the dimmer nuclei of the treated wells into pieces: a
comparison of 400 or 1200 with the automatic one has a clear answer. A real
acquisition (the Zenodo set in `~/data/zenodo/8287221`, or one of
`ConvertersTestData`) can follow, briefly, to show that the same workflow runs on
real data.

## The work

### A. The UI for people

**A1. The words.** One pass over every text of the page. Examples, from the page as
it is:

- "Projects · a dataset, its workflow and its runs" → "Projects".
- "Cannot run · 1 reason", and "refused: the scan convert_init has not probed: send a
  scan request" → one button, "Scan raw data".
- "has not probed" / "probed" → "Not scanned" / "Scanned".
- "8 waiting" → "8 queued"; "closed" → "Up to date", or nothing.
- "The counts are not final: …" → a `≈` before the count, with the text as a tooltip.
- "primary · auxiliary" → "runs once per unit".
- "default · the parent of unit" → "Auto: the parent well".
- "temporary: a run removes the data of these nodes when no later job needs it" → a
  toggle "Intermediate (cleaned up)", with the text as a tooltip.
- "a template of an output can read {unit.name}, …" → a tooltip on the path.
- "refused cs." and the other heads of the table of a run → short words, with a
  tooltip.
- "the workflow as a file · export · import…" → a `⋯` menu.
- "show [what the next run changes ▾] ☐ only these" → a segmented control: Next run ·
  Inputs · Outputs · Run N.
- "Select a node to read its record. The arrow keys move in the tree." → an icon and
  "Select an item".

The words of the states (exists, new, re-runs, queued, blocked, failed, up to date)
are shared by every pane, so they change once, in P2 below, with the tests that read
them.

**A2. The visual system.**

- One scale of colours for the states, the same in the chips, the tree, the graph and
  the plate: exists, new, re-runs, queued, blocked, failed.
- One icon for each type of node (plate, well, image, label, table), the same in the
  tree, the graph and the editor.
- A hierarchy: the titles of steps and the Run button are big and dark, the secondary
  text is one step quieter, no small capitals for labels.
- The column of steps at the right of the tree becomes a small chip in the colour of
  the step.

**A3. The bindings of a step.** Each node argument is a sentence of tokens that a
click edits:

- The primary argument has a band of its own: "Runs once per [image] from [Convert]",
  and the count of jobs. It says how many jobs there are, so it comes first.
- A secondary argument with its default shows the result, not the mode: "Auto: the
  well that holds it", and a link "Override". The select default / related / from is
  behind it.
- The relations in words: `derived_from` → "made from it", `descendant_of` → "inside
  it", `ancestor_of` → "that holds it", `sibling_of` → "next to it".
- `where` and `any of` are behind "Advanced filter", and in view only when one exists.
- An example row: one real pair of nodes from the preview ("plate.zarr/A/1/0 +
  labels/nuclei"). An example explains a binding faster than the name of a relation.
- The glyph `1 → 1 ×8` in words: "✓ 1 label each", or "⚠ 3 images have no label"
  in the colour of a warning.

**A4. The parameters.** Widgets from the JSON Schema:

- First, the shapes of the real tasks. The threshold of
  `basic_analysis_tasks.tasks.threshold_segmentation` is `float ≥ 0 | None`, an
  `anyOf` with `null`, and its `channel` is a nested model through `$ref`; today both
  fall to the JSON field (`ParameterForm.svelte`, `kind`). An `anyOf [T, null]` is the
  widget of `T` with "none" as the empty value; a `$ref` is resolved, and a nested
  object is a group of fields that folds, with JSON only as the way out.
- A number with a minimum and a maximum: a slider with a field. With no maximum, a
  field only. A short enum: a segmented control.
- The description under the field, with the unit when the schema has one. The tasks of
  the real plate have no description today: P7 below adds them, and a maximum where
  one is honest.
- A value that is not the default has a dot and "reset".
- **The cost of the next run**, beside the field that changed last: "Next run: 8
  Segment nuclei, then 8 Measure and 4 Well table; Convert is kept". It is read from
  the preview of the draft, which the page has: the jobs of each step and the ones
  that wait. It is the cost of the next run, not of one field, since the draft is
  saved at once; so it says "Next run", and no "re-runs". This is the moment of the
  demo that no other tool has.

**A5. The layout of the editor.** Inputs, then a card of the task (name, package,
docs one click away), then the parameters, then the outputs as chips with their
counts ("label · 8 · +8 next run").

### B. The dataset and the runs

**B1. The plate view.** A second view of the dataset pane beside the tree: the grid
of the wells, placed by the values `row` and `column` that each well holds (the demo
and the CellVoyager converter both write them), each well in the colour of its state,
the same lens as the tree (next run, inputs, outputs, a run). A click on a well opens
it in the tree. During a run the wells fill as their jobs end.

**B2. Progress in the graph.** During a run each box of a step fills with done/total,
and turns red with a count when a job fails. The graph is there already
(`ui/src/lib/Dag.svelte`); the counts come in the summaries of a run on the
websocket, once for each round of the plan, not for each job.

**B3. Links to the explorer.** "Explore table" on the record of a table node,
"Explore results" at the end of a run. The server serves the explorer at `/explorer`
when it is built (`pixi run -e explorer explorer-build`; without it the address is a
404), and the explorer reads `app`, `node` and `table` from its address
(`packages/explorer-core/src/lib/fragment.js`), so the link opens it on the dataset
with the table chosen. `explorerAddress` in `ui/src/lib/viewer/window.js` takes a
`table`.

### C. Agents

**C1. The MCP server.** A thin layer over the HTTP API (`fractal_app_lite/api.py`).
It reads the token of the server from the file `token` of the home folder, and again
after a 401: the token changes at each start of the server (`guard.py`). It sends
`x-fractal-author: Claude` on every request, and the revision of the workflow on each
write. The tools:

- `describe_dataset`: the types of nodes, how many of each, the plate.
- `list_tasks`, `describe_task`: the tasks, with their arguments and the JSON Schema
  of their parameters.
- `get_workflow`, `set_workflow`: the workflow as the spec has it, with its revision.
  A write on a revision that is not the last one is refused, and the tool says so.
- `preview`: the counts of each step, what the next run creates and deletes, and each
  blocked and refused case with its reason in words. This is the tool that makes the
  agent good: it checks a workflow in seconds and touches no data.
- `run`, `run_status`: a run of the workflow as it is. A run on a subset is a
  workflow with a `where` on the primary argument: there is no run of a part.
- `save_version`, `list_versions`, `restore_version`: the named versions of C5, with
  Claude as the author. A restore is a write of the workflow.
- `ask_to_compare`, `wait_for_choice`: opens a comparison (C4) and waits for the
  choice in bounded polls; after about two minutes it answers "still open", and the
  agent asks again.

**C2. The skill.** A short text for Claude Code: the model of a workflow (scan, step,
primary and secondary arguments, defaults, relations, filters), how to read a
preview, and the rules: save a version before an experiment, preview after each
change, never start a full run or a delete without the person. And what the real
tasks need, learnt in the review:

- A Measure with its default label binding is blocked (8 blocked in the preview):
  bind its label `derived_from` the segmentation step.
- The channel is a model, `{"label": "DAPI"}`, and a wrong label fails only when the
  job runs, not in the preview.

**C3. The page follows the agent.** Today the page reads the workflow once when it
opens a project (`stores/live.js`), and saves its draft 500 ms after each edit with a
write that checks nothing (`stores/workflow.svelte.js`): a workflow that an agent
writes is not in the page, and the draft can save over it. So:

- The workflow has a revision. A write gives the revision that it read, and a write
  on an old one is a 409 (the contracts below).
- The websocket says that the workflow changed, with its revision and its author. The
  page ignores the news of its own write. With no edit of its own waiting, it takes
  the new workflow with `replace()`, which keeps undo, and not `load()`, which clears
  it. With an edit waiting, it says "Claude changed the workflow" and offers "Take
  theirs" or "Keep mine", and saves nothing until the person chooses.
- Each change of the agent is one step of undo in the page.
- An activity line, a new component and not the "Activity" of the bar: "Claude added
  the step Segment nuclei", "Claude previewed: 2 jobs, nothing blocked". It shows the
  writes and the previews that come with `x-fractal-author`; the words of a write come
  from the diff of the two workflows (`workflow/diff.js`).
- When an agent opens a comparison, the page offers to open it.

**C4. The comparison.** For two results with no number to tell them apart.

- The trials are in the model already, and the review ran them on the server: two
  steps of the segmentation, each with its own `label_name` and threshold, and a
  `where` on the path of the primary argument that keeps one image, give one job
  each; the two labels sit on the same image (`labels/{label_name}`); Measure and
  Well table name the segmentation step by id, so they do not see the trials and stay
  up to date; the two jobs ran in 1.2 s.
- The page: one image, the two labels side by side in two vizarr viewers whose
  cameras move together. `Vizarr` takes `viewState` and `onViewStateChange`
  (`ui/src/lib/viewer/vizarr/mount.jsx`), and each viewer has its own state: `mount()`
  gives the camera to the page, and the page guards against one viewer moving the
  other back. A switch for the image, and "Keep A" / "Keep B".
- The choice goes back to the agent through `wait_for_choice`. The person can also
  open the comparison from the page, with no agent.
- The way back if the page is late: the window of the viewer that exists lists every
  label of an image, each with its opacity, so the two labels can be compared there.

**C5. Named versions of the workflow.** For people and for agents alike.

- What is there: the server keeps one workflow for each project, and a copy with each
  run. The page has the diff of two workflows in words (`ui/src/lib/workflow/diff.js`)
  and "Restore this workflow" (`ui/src/lib/run/RunWorkflowDiff.svelte`). Undo lives in
  the page only, and nothing of it stays after a reload.
- New: a table of versions in the database of the server: a name, the time, the
  workflow, and who made it, a person or an agent (with its name). "Save version…" in
  the page, and `save_version` in the MCP server.
- In the page: a list of the versions, each with a mark for a person, an agent or a
  run, the diff in words against the workflow of now, and "Restore". The copy of a
  run is in the same list.
- The way to clean up an experiment is one: restore the version from before it. For
  the trials of C4, with the chosen threshold.

**The preview says what a run deletes.** The review found that when a step leaves
the workflow, its nodes are in `overwrite` and not in `gone` of the preview, since
`gone` is found by the task and not by the step (`application.py`, the part that
builds `gone`); the Run button then says "2 created again", and the run deletes them.
At the end of the story this would be the wrong text on the screen. A node is gone
when no step of the draft can create it again: P3 fixes it, with a test.

**Showing that Claude is not making it up.** `/mcp` in Claude Code lists the tools
of the app. The skill is a file that the audience can read. The writes and the
previews of Claude show in the activity line of the page, and the numbers of its
preview are the numbers on the Run button.

### D. The demo itself

No script and no recordings: a show-and-tell. The plate, its thresholds and the time
of its run are P17's; the rehearsal of the agent stories is P18. What is left is a
checklist for the day before:

- The demo machine: the UI built, the explorer built (`explorer-build`), the comparison
  tried in the Chrome of that laptop, and the MCP server of `.mcp.json` enabled in the
  Claude Code of that laptop.
- `main` is frozen half a day before the demo: only the fixes of the rehearsals.

## The work in parallel

Git is the orchestrator. Each package of work below is one branch and one pull
request against `main`. A package starts from `main` once the pull requests of all
the packages that it depends on are merged, and not before. Two packages that can run
at the same time never edit the same file, and never edit a test that reads a text
of the other: the column "owns" says which files are whose.

### The graph

```mermaid
graph LR
  P1[P1 styles and components] --> P8[P8 parameters]
  P2[P2 words and test ids] --> P8
  P1 --> P9[P9 bindings and layout]
  P2 --> P9
  P1 --> P10[P10 plate view]
  P2 --> P10
  P1 --> P11[P11 bar, runs, graph, explorer]
  P2 --> P11
  P1 --> P12[P12 page follows agent]
  P2 --> P12
  P3[P3 server: revision, events, gone] --> P12
  P3 --> P4[P4 server: versions, comparisons]
  P4 --> P13[P13 versions panel]
  P12 --> P13
  P4 --> P14[P14 comparison page]
  P1 --> P14
  P2 --> P14
  P5[P5 MCP server and skill] --> P15[P15 MCP: versions, compare]
  P4 --> P15
  P7[P7 task descriptions]
  P17[P17 demo projects] --> P18[P18 MCP rehearsal]
  P15 --> P18
  P8 --> P16[P16 sweep]
  P9 --> P16
  P10 --> P16
  P11 --> P16
  P13 --> P16
  P14 --> P16
  P15 --> P16
  P7 --> P16
  P18 --> P16
```

### The packages

| id | branch | what | depends on | owns | size | model |
| --- | --- | --- | --- | --- | --- | --- |
| P1 | `demo/p1-styles` | A2: the tokens of colour and type, one scale of states; shared components | none | `ui/src/app.css`, new `ui/src/lib/ui/*` (`StateChip`, `NodeIcon`, `Segmented`, `Menu`) | ½ day | Opus 5.5 |
| P2 | `demo/p2-words-testids` | The glossary of A1 in a new `lib/words.js`, which takes in `lib/run/words.js`; the words of the states changed once in every pane; each test that reads a text of another pane reads a `data-testid` or a `data-state` instead (list below) | none | `lib/words.js`, `lib/run/words.js`, the lines of the state words and of the test ids in every component, and the assertions of every spec | ½ day | Opus 5.5 |
| P3 | `demo/p3-server-revision` | The revision of the workflow and the 409; the author of each request; the new fields of the websocket message; the `gone` of the preview by step | none | `src/fractal_app_lite/*.py`, `tests/` of `fractal-app-lite` | ½ day | Fable 5.2 |
| P4 | `demo/p4-server-versions` | The versions and the comparisons, in the database | P3 | `src/fractal_app_lite/*.py`, `tests/` of `fractal-app-lite` | 1 day | Fable 5.2 |
| P5 | `demo/p5-mcp` | C1 over the endpoints of today and the revision of P3's contract; C2, the skill | none | new `packages/fractal-mcp/`, new skill folder, `pixi.toml`, `tests/test_boundaries.py`, `README.md`, `.github/workflows/*` | 1 day | Opus 5.5 |
| P6 | — | Retired (2026-12-12): no script; the plate is P17's, the rehearsal P18's, and the rest is the checklist of D | — | — | — | — |
| P7 | `demo/p7-task-docs` | The descriptions of the parameters of the tasks of the real plate, and a maximum where one is honest; their manifests written again | none | `packages/basic-analysis-tasks/`, `packages/cellvoyager-converter/` | ½ day | Sonnet 5.5 |
| P8 | `demo/p8-parameters` | A4: `anyOf [T, null]`, `$ref`, groups, sliders, descriptions, reset, the cost of the next run | P1, P2 | `lib/ParameterForm.svelte`, new `lib/params/*`; `ui/tests/editor.spec.js` for the parameters | 1 day | Opus 5.5 |
| P9 | `demo/p9-bindings` | A3, A5, and A1 for these files | P1, P2 | `lib/workspace/StepEditor.svelte`, `ScanEditor.svelte`, `Section.svelte`, `lib/Entries`, `Where`, `Glyph`, `Condition`, `Filters`, `Sources`, `RenameId`, `lib/tasks/TaskDoc.svelte`; `ui/tests/editor.spec.js` for the inputs | 1 day | Opus 5.5 |
| P10 | `demo/p10-plate` | B1, and A1 for the dataset pane | P1, P2 | `lib/workspace/DatasetPane.svelte`, `NodeDot.svelte`, `lens.js`, `rows.js`, new `lib/plate/*`; `ui/tests/lens.spec.js` | 1 day | Opus 5.5 |
| P11 | `demo/p11-shell-runs` | B2, B3, and A1 for the bar, the outline, the runs and the record of a node | P1, P2 | `lib/shell/TopBar.svelte`, `lib/run/*` but `words.js`, `lib/workspace/WorkflowBar.svelte`, `NodeDetail.svelte`, `EditorPane.svelte`, `Outline.svelte`, `lib/Dag.svelte`, `lib/workflow/layout.js`, `edges.js`, `lib/viewer/window.js`; `ui/tests/workspace.spec.js`, `runs.spec.js`, `history.spec.js`, `demo.spec.js`, `live.spec.js`, `graph.spec.js` | 1 day | Opus 5.5 |
| P12 | `demo/p12-follow` | C3 in the page: the revision on each save, the news of the websocket, `replace()`, "Take theirs / Keep mine", the activity line | P1, P2, P3 | `lib/stores/live.js`, `lib/stores/workflow.svelte.js`, `lib/workspace/Workspace.svelte`, `lib/workflow/diff.js`, new `lib/agent/*`; new `ui/tests/follow.spec.js` | 1 day | Fable 5.2 |
| P13 | `demo/p13-versions` | C5 in the page: the panel of versions; the offer to open a comparison | P4, P12 | new `lib/versions/*`, and after P12: `lib/stores/live.js`, `lib/workspace/Workspace.svelte`; new `ui/tests/versions.spec.js` | ¾ day | Opus 5.5 |
| P14 | `demo/p14-compare` | C4 in the page: two viewers, the cameras together, the choice | P1, P2, P4 | new `routes/compare/[name]/`, new `lib/compare/*`, `lib/viewer/*` but `window.js`; new `ui/tests/compare.spec.js` | 1 day | Fable 5.2 |
| P15 | `demo/p15-mcp-versions` | C1: the tools of the versions and of the comparison | P4, P5 | `packages/fractal-mcp/` | ½ day | Sonnet 5.5 |
| P17 | `demo/p17-demo-projects` | The list of demo projects in place of the demo button (`GET /api/demos`, `POST /api/demo` with `project`); "Nuclei of cardiomyocytes", a CellVoyager plate that `cellvoyager-converter make-sample` writes from the sample of ngio, run by the real tasks; the blobs kept as "Engine test" | none | `lib/projects/*`, `fractal_app_lite/demo.py`, `packages/cellvoyager-converter/` (the sample, and three dependencies in its `pyproject.toml`), `tests/test_demos.py`; added to: the demo endpoints of `api.py` and `requests.py` (the default stays the engine test), `createDemo` of `lib/stores/actions.js`, `DEMOS` of `lib/words.js`, `PIL` in `tests/test_boundaries.py`, the demo button of `ui/tests/demo.spec.js`, the README | done, PR #26 | Opus 5.5 |
| P18 | `demo/p18-mcp-rehearsal` | The two agent stories of the demo, run by Claude through the MCP server on the cardiomyocytes, with the person at the page: what breaks is fixed here or named for P16. Its record is a new `docs/demo-rehearsal.md`: the prompts, what each step showed, and what was fixed | P15, P17 | `docs/demo-rehearsal.md`, the fixes it needs in `packages/fractal-mcp/` and the skill | ½ day, with the person | Opus 5.5 |
| P16 | `demo/p16-sweep` | A1 and A2 on what is left (`lib/tasks/*` but `TaskDoc`, `lib/shell/Activity`, `Notices`, `Dialog`), screenshots, the whole suite | all | what is left | ½ day | Sonnet 5.5 |

The paths of the UI are under `packages/fractal-app-lite/ui/src/` and
`packages/fractal-app-lite/ui/tests/`. P8 and P9 share `editor.spec.js`: P8 writes
its tests in a new `describe` block at the end of the file, and P9 changes the ones
that are there.

**The tests that P2 changes.** The review found these specs reading a text that
another package changes; each one reads a test id or a state after P2:

- `workspace.spec.js` (lines 23, 24, 67, 88, 93, 105) and `history.spec.js` (44): the
  counts of the outline ("8 to run", "4 waiting", "8 exist") and the words of the
  lens in `lens.js`.
- `lens.spec.js` (43, 49, 78): the texts of the record of a node, and the button "2
  candidates" of the step editor.
- `graph.spec.js` (32, 56): the glyph and "not final" of the step editor.
- `tasks.spec.js` (46): the limits `> 0 · < 1` of the form of the parameters.
- `run/runButton.test.js`, a unit test of the words of the Run button.

### The waves

- **Wave 1, at the start:** P1, P2, P3, P5, P7. P1, P2 and P3 are small on
  purpose: they unblock everything else.
- **Wave 2, at about half a day:** P8, P9, P10, P11 when P1 and P2 are merged; P12
  also when P3 is merged; P4 when P3 is merged.
- **Wave 3, at about a day and a half:** P13, P14 and P15 when P4 is merged (and P12
  for P13, P5 for P15).
- **Added on 2026-12-12:** P17, then P18 when P15 and P17 are merged.
- **Wave 4:** P16 when everything else is merged; then `main` is frozen, and the
  checklist of D runs on it.

The longest chain is P3 → P4 → P14 → P16: ½ + 1 + 1 + ½ = 3 days, with no room. If it
is late, the comparison uses the window of the viewer that exists (C4, "the way
back"), and P14 waits for after the demo. The chains of the editor (P1, P2 → P8, P9 →
P16) take 2 days and have a day of room.

**The models.** Opus 5.5 at effort high is the default. Fable 5.2 runs the packages
where a quiet mistake costs the most: the contracts of the server (P3, P4), the page
that follows the agent (P12) and the cameras of the comparison (P14). Sonnet 5.5 runs
the small and mechanical ones (P7, P15, P16). A session cannot change the model it
was started with by itself: the person sets it (`/model` in Claude Code) at the stop
of "Running a session" below.

### Running a session

Every session starts from the same prompt, `docs/demo-session-prompt.md`. Its first
step finds the package that comes next and stops, so that the person sets the model
of that package before any work starts:

1. The session reads this page and the state of git (merged pull requests, branches
   `demo/*` on `origin`, open pull requests).
2. It takes the first package of the queue whose dependencies are merged and that no
   branch or pull request claims. The queue, in order of priority:
   P3, P1, P2, P4, P9, P8, P12, P5, P14, P10, P15, P11, P13, P7, P17, P18, P16 (P6
   is retired).
3. It says which package, its model in the table above, which packages are waiting
   and on what, and stops.
4. The person switches the model if it is not the one of the package, and answers
   "go" (or names another package).

So the person never has to work out what comes next: a new session says it.

### The rules of each pull request

- It touches only the files it owns. When a package needs a change in a file that
  another one owns, it asks for it in that package, or waits for its merge.
- A few files are shared, because many packages need a line in them:
  `ui/tests/helpers.js`, `lib/api.js`, `lib/stores/*` other than the two of P12,
  `routes/+layout.svelte`, and, once P1 and P2 are merged, `lib/ui/*` and
  `lib/words.js`. A package only adds to them (a new function, a new export, a new
  word) and changes no line that is there; it rebases on a conflict. Any other file
  that is not in the table belongs to P16.
- A test reads a test id or a state, not the text of another pane. A package that
  changes a text of the page changes the tests of its own pane that read that text.
- Before the merge, the branch is rebased on `main`, and `pixi run -e app test`,
  `pixi run -e app ui-unit` and `pixi run -e app ui-test` pass on it. A green branch
  that was not rebased can turn `main` red with no conflict in git.
- A package uses the words of `lib/words.js` and the components of `lib/ui/`, and
  adds no colour of its own.
- Before the merge, a review runs on Fable 5.2, in a session of its own that did not
  write the package: it reads the diff against the plan and the code it touches, and
  the person merges after it.

### The contracts

P3 and P4 build these; P5, P12, P13, P14 and P15 are written against them from the
start, so the waves can run at the same time.

- **The author.** Any request can carry `x-fractal-author: <name>`, the name of an
  agent. A request without it is a person's. The server keeps the author with each
  write of the workflow, each version, each run and each comparison.
- **The revision of the workflow.** `GET /api/datasets/{dataset}/workflow` answers
  the workflow as today, with its revision in the header `ETag`. `PUT` with
  `If-Match: <revision>` is refused with 409 when the revision is not the last one,
  and the answer holds the last revision. A `PUT` without `If-Match` still works, so
  nothing old breaks; the page and the MCP server always send it.
- **The websocket.** No new kind of message: the server sends the one message it
  sends today (`{busy, resync, refresh, runs, jobs}`, `api.py`), with three more keys,
  each empty when nothing of it changed:
  - `workflow`: `{revision, author, time}` of the last write, or `null`;
  - `activity`: a list of `{author, action, time, detail}`, where `action` is
    `write`, `preview`, `version`, `run` or `comparison`, for the requests of an
    agent;
  - `comparisons`: the ids of the comparisons that were opened.

  On `resync`, the page reads the workflow and the open comparisons again.
  `live.js` sets `busy` from each message as it does today, so the three keys go in
  the same message and never alone.
- **The versions.** `GET /api/datasets/{dataset}/versions` lists `{id, name, time,
  author}`. A saved version has the id `v<number>`, the copy of a run `run-<id of the
  run>` with the author `{"kind": "run", "name": "run 3"}`; a person is `{"kind":
  "person"}`, an agent `{"kind": "agent", "name": "Claude"}`. Times are ISO 8601 in
  UTC. `GET …/versions/{id}` adds `workflow`. `POST …/versions` with `{name,
  workflow?}` saves one (the workflow of now when `workflow` is missing). A restore is
  a `PUT` of the workflow: there is no endpoint for it.
- **The comparisons.** In the database. `POST /api/datasets/{dataset}/comparisons`
  with `{question, image, a: {node, note}, b: {node, note}}`, where `image` is the path
  of an image node and `node` the path of a label node, gives `{id}`. `GET
  …/comparisons?state=open` lists the open ones. `GET …/comparisons/{id}?wait=25`
  answers `{id, question, image, a, b, author, state: "open" | "chosen", choice: "a" |
  "b" | null}`, and waits up to `wait` seconds (25 at most) for a choice. `POST
  …/comparisons/{id}/choice` with `{choice}` records the choice of the person.
- **The preview.** Unchanged in shape. `gone` lists each node that a job made and
  that no step of the draft can create again.

## Later

The cuts of the review, kept as the work after the demo.

- **The home** (A6): a card for each project with a small map of its plate and the
  result of its last run; with no project, a big "Try the demo". The plate grid of
  P10 is made to be used here.
- **More of the visual system** (A2): transitions when a pane opens, a toast for
  "saved" with undo, focus rings.
- **More of the parameters** (A4): `{` in a path field offers the names of a
  template; "Show only changed" for a task with many parameters.
- **More of the comparison** (C4): a grid of small images, several fields and both
  labels, beside the two viewers.
- **More of the versions** (C5): the diff of any two versions, not only against the
  workflow of now.
- **A table of results for the agent**: a tool that reads a table, for a measure of
  quality when there is one. It needs an endpoint, and the side of the app opens no
  file of a dataset, so it goes through the runner.
- A chat inside the app, on the same MCP server. Claude Code beside the app shows
  "any agent can drive this" better for now.
- A smarter "+ step" menu: the agent takes its place in the story.
- A planned failure in the demo.
- The names of the channels in the page: nothing gives the app the channels of an
  image without opening a file.
- Dark mode, installing task packages from the page, Slurm, several users.
