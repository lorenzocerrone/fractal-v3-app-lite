# The centre pane: an implementation plan

Written 2026-12-12, after a mock discussion with the user and a review of the mocks by
five roles (end user, UX, accessibility, frontend, backend). Nothing of this page is
built yet. The file and line references come from the reviewers; the main ones were
checked against the code, the others were not.

Mocks: `docs/centre-pane-mocks/`, a copy of the page "Workflow-first" of
https://claude.ai/artifact/XKHaGaCssbherqMrpCyBhH (boards F to R). The user approved
this plan and these mocks on 2026-12-12: a step builds what they show. The comparison
in the centre (board R, step 9) was added the same day, after the user saw that the
mocks left it out.

## Start here

**The problem.** The centre of the workspace always shows the editor of one step. While
a run goes on, or while the user looks at the dataset, most of the screen is a form
that does not change.

**The change.** The three panes stay, and so do the words. One rule is new: the centre
shows what is selected, one thing at a time. A step, the workflow, a run, a node, the
history, the changes between two workflows, or a comparison of two results.

**Decided with the user (2026-12-12):**

- The centre follows the selection. One thing at a time, no split.
- A run that the person starts from this page takes the centre. A run that another
  started (an agent, another window) does not: the status line says it and offers
  "Show run N". Nothing switches the centre when a run ends.
- The run drawer becomes one status line. Plan, jobs, log and history move to the
  centre. A log peek in the status line comes later, if it is missed.
- The workflow is a graph in a window that moves and zooms. No stacking of like steps.
- The graph in the centre goes left to right: workflows are shallow and wide. The list
  of steps at the left stays top to bottom.
- A mouse wheel zooms. On a trackpad, two fingers move the graph and a pinch zooms.
- A count of jobs has a time beside it where the last run has times for these steps.
- The step editor has a small example output, folded by default.
- The changes between two workflows are named "Changes". "Compare" stays the name of
  the choice between two results.
- One value can be taken back alone, after the restore of a whole workflow works.
- A comparison of two results shows in the centre, as a run does: the page `/compare`
  goes. The centre never opens one by itself: the status line and the history offer
  it. The list of the comparisons is in the history.
- Workflow-first, not a data browser. Not plate-centric. Close to the UI of today.

**Taken from the review with no further discussion:** a keyboard path in the graph, a
second mark beside each colour that carries state, a floor for the size of the names in
the graph, a rule for reduced motion, the revision check on a restore, and a label on a
plan that is shown while a run goes on.

## The order

Each step ships by itself and leaves the app working. The server track runs beside the
UI track: a UI step that needs it says so.

| Step | What the user sees | Size | Needs |
|---|---|---|---|
| 1 | Nothing new | S | |
| 2 | Nothing new | M | |
| 3 | The workflow in the centre, with the plan | M | 1, 2 |
| 4a | A run in the centre, the drawer as one line | M | 3 |
| 4b | A run of another does not take the centre; failures in groups | M | 4a |
| 5 | The history and the changes in the centre | M | 4a |
| 6a | The graph of the centre left to right | M | 4a |
| 6b | The graph in a window that moves and zooms | M | 6a |
| 7 | A node in the centre, with its preview | M | 1 |
| 8 | The step editor says its runs, and shows an example output | S | 4a, S2, 7 |
| 9 | A comparison of two results in the centre | M | 4b, 5, 6a |
| W1 | The reasons in the plan, and "made with / now" on a node | S | S1, 3, 7 |
| W3 | All the runs of a node | S | S3, W1 |
| S1 | A reason for each step of the plan, from the server | M | |
| S2 | The jobs of one step in the next run, from the server | S | S1 |
| S3 | The runs that made a node, from the server | M | S2 |
| S4 | Lighter live updates | S | 4a, S3 |

Sizes are a guess: S is a day or less, M a few days.

"Needs" is the whole rule of what can start: a step is ready when every step of its
"Needs" is merged into the branch of the plan and no branch claims it. Two steps that
are ready at one time never own the same file, so they can be built at one time in two
clones. (The steps of the server track are in a chain for this reason: they share
`api.py`.) At the start, 1 and S1 are ready. After 1: 2 and 7. The longest chain is
1, 2, 3, 4a, 6a, 6b.

The order of the queue, when more than one step is ready: 1, 2, 3, 4a, S1, 7, 6a, 4b,
5, S2, 6b, 9, 8, S3, W1, W3, S4.

## How this plan is built

As `CLAUDE.md` says for a large plan, with `/build-step centre-pane <step>`.

- **The branch of the plan:** `plan/centre-pane`, from `main`. Every step goes into it
  by a pull request. It goes to `main` at the end, after the review of the user.
- **The branches of the steps:** the exact names of the table below. The name is the
  claim: a session pushes the branch and opens a draft pull request before it builds,
  and git refuses a second push of the same name.
- **The mocks:** `docs/centre-pane-mocks/`, with a README that says which board is
  which file.
- **The tests of every step:** `pixi run -e app test`, `pixi run -e app ui-unit`,
  `pixi run -e app ui-test`. A step of the server track also runs
  `pixi run -e dev test`.
- **The model:** the one of the session, for every step. The review runs on Fable.

Paths below are under `packages/fractal-app-lite/ui/src/lib/` for the UI and under
`packages/fractal-app-lite/src/fractal_app_lite/` for the server. A step owns the new
files it adds, the files of its row, and the tests of what it changes.
`tests/helpers.js`, `words.js`, `api.js` and `app.css` are shared: a step adds to them
and changes no line of another step.

| Step | Branch `centre-pane/…` | Owns | Mocks | Not in this step |
|---|---|---|---|---|
| 1 | `1-centre-key` | `stores/query.js`, `stores/selection.svelte.js`, `workspace/EditorPane.svelte`, `tests/helpers.js` | none | Anything the user sees |
| 2 | `2-graph-inputs` | `Dag.svelte`, its call in `workspace/Outline.svelte` | none | Another direction, anything the user sees |
| 3 | `3-workflow-view` | `workspace/Outline.svelte` (the title), `run/PlanTab.svelte`, `run/RunButton.svelte`, the new view | F | The "Why" column (S1), left to right (6a) |
| 4a | `4a-run-view` | `run/RunDrawer.svelte`, `run/RunDetail.svelte`, `run/JobsTab.svelte`, `run/LogTab.svelte`, the drawer in `workspace/Workspace.svelte`, the new view, the specs of the drawer | G | What 4b lists. The History tab moves to the centre as it is: step 5 changes it |
| 4b | `4b-run-start` | `stores/actions.js`, `run/JobsTab.svelte`, the status line of 4a | G, Q | The log peek |
| 5 | `5-history-changes` | `versions/*`, `run/HistoryTab.svelte`, `run/RunWorkflowDiff.svelte`, the two new views | O, P | "Take it back" for one value is the last commit of the step, after the restore works |
| 6a | `6a-left-to-right` | `workflow/layout.js` and its tests, `Dag.svelte` (direction), the centre of `workspace/Workspace.svelte` | F, G, N | Moving and zooming |
| 6b | `6b-move-and-zoom` | The new window around the graph, `Dag.svelte` (keyboard, marks, names), `app.css` (reduced motion) | N | Stacking of like steps |
| 7 | `7-node-view` | `workspace/NodeDetail.svelte`, `workspace/DatasetPane.svelte`, the new preview | H, L, M | Tables that are not Parquet, "made with / now" (W1), "Its runs" beyond the last one (W3) |
| 8 | `8-step-runs` | `workspace/StepEditor.svelte`, `params/Field.svelte` | M, Q | A picture of a value that was not run yet |
| 9 | `9-comparison` | `compare/*`, `routes/compare/[name]/+page.svelte`, `versions/CompareOffer.svelte` and its place in `workspace/Workspace.svelte`, the line of a comparison in the status line, the rows of the comparisons in the history, `tests/compare.spec.js` | R, O | What is in the two viewers. A new mark for what an agent made |
| S1 | `s1-plan-reasons` | `fractal-engine/.../plan.py`, the effect in `application.py`, `api.py` | none | A change of the `Preview` of the spec, anything in the page |
| S2 | `s2-step-jobs` | `plan.py`, `api.py` | none | Anything in the page |
| S3 | `s3-node-runs` | `store.py`, `api.py` | none | Anything in the page |
| S4 | `s4-live-updates` | `stores/live.js`, `api.py` | none | |
| W1 | `w1-reasons-in-page` | `run/PlanTab.svelte` (the "Why" column), `workspace/NodeDetail.svelte` ("made with / now") | F, H | |
| W3 | `w3-node-runs-in-page` | `workspace/NodeDetail.svelte` ("Its runs") | H, L | |

A step of the server track changes no file of the page. W1 and W3 put its data in
the views, when the step of the server and the steps of the views are merged.

## UI track

### 1. One key says what the centre shows

Today the address holds four keys (`step`, `node`, `run`, `job`), all at once
(`ui/src/lib/stores/query.js`). Nothing says which one owns the centre, and the
workflow, the history and the changes have no key.

- Add the key `show`: `step`, `workflow`, `run`, `node`, `history`, `changes`,
  `comparison` (with the key `comparison` for its id, as `run` has). Add
  `with` for the two sides of the changes. The four keys of today stay: each one is the
  memory of its kind, so "back to the step" finds the step.
- A change of `show` is a place in the history of the browser (`historyMode`). One Back
  control in the centre does what the Back of the browser does.
- `EditorPane.svelte` becomes the switch on `show`. With no `show`, it is `step`: the
  app behaves as today.
- Two strengths of highlight in the side panes: "in the centre" and "related to it".
- Tests: the unit tests of `query.js`. In `tests/helpers.js`, `drawerTab`,
  `showRuns` and `showWorkflow` become one `show(page, kind)`, still on the drawer.

Done when: every test passes with no change of behaviour, and the address of a page
says what its centre shows.

### 2. The graph takes what it draws

`Dag.svelte` reads the draft and "the active or the last run" by itself, and one
derived value holds both the layout and the state, so the layout runs again at each
live update.

- Props: `workflow`, `progress`, `marks` (changed, added), `direction`.
- Two derived values: the layout reads the structure only; the state is laid over it.
- The outline keeps calling it with the draft and the run of today.

Done when: the outline graph is the same, and a live update no longer runs the layout.

### 3. The workflow in the centre

- The title "Workflow" of the outline can be selected.
- The centre shows the graph and `PlanTab` as it is. The count on the Run button opens
  this view.
- The "Why" column of the mock is W1. Until then the plan says what it says today.
- The plan keeps the deleted nodes and the blocked and refused jobs that it shows today.
- A plan shown while a run goes on says so: the server computes it on records that the
  run is still changing.

### 4. A run in the centre, and one status line

Two steps. **4a**: the first two points, and the tests. **4b**: the rest.

- `RunDetail`, `JobsTab` and `LogTab` move to the centre nearly as they are: they read
  the stores, not props.
- The drawer becomes one line: the run, its state, done of total, the failed count, and
  a selected state when the centre shows it. `data-kind` stays on it for the tests.
- Take the centre only for a run started in this page (`stores/actions.js` already
  knows this for the drawer). For another run: the status line, with who started it and
  "Show run N".
- Do not move the focus. Announce "Run N started" in a polite status region; the
  workspace has none today.
- The failed jobs are grouped by their error message, with the count. "Failed only"
  stays. "Run again what failed" is a button of the run view.
- The confirmation before a run deletes nodes stays as it is.
- Tests: `history.spec.js`, `live.spec.js`, `lens.spec.js` and `runs.spec.js` assert the
  drawer tabs (about 18 lines); the helper of step 1 takes most of it.

### 5. The history and the changes

- One list in the centre: the saved versions and the copy of each run, the newest
  first. `GET /versions` already gives both; `Versions.svelte` already says "N changes
  since". Add the columns of `HistoryTab` to the rows of the runs. The Versions rail goes.
- "N changes since" needs the workflow of each row: compute it for the rows in view only.
- A row of a run opens the run. A row of a version opens its changes.
- Each row says what changed against the row before it, in a few words.
- The Changes view: the list of `RunWorkflowDiff` and `diff.js`, and the graph of step
  2 with the marks. A removed step is listed beside the graph.
- Restore sends `If-Match`. Without it, a restore can overwrite an edit that an agent
  just made. Offer "Restore" only when one side is the workflow of now.
- The cost of a restore: `POST /preview` with the old workflow and `new: true`.
- "Take it back" for one parameter: a second pass, after the restore.
- The probes of the scans stay reachable from here, but the page must not become "the
  rest". Open point 2. The comparisons of results become rows of this list in step 9;
  until then the notice above the panes and the page `/compare` stay as they are.

### 6. Left to right, moving and zooming

Two steps. **6a**: the first two points. **6b**: the rest.

- The centre must not scroll while it shows a graph, and the editor's `max-width` must
  not hold the graph.
- `layout.js` gets `direction`. It is not a quarter turn: the distance between ranks
  becomes the width of a box plus a channel, the ports spread over a side of 30 px and
  not of 118 px, and the arrowheads and badges point right. The 8 tests of
  `layout.test.js` get a mirror. The outline graph stays top to bottom.
- Moving and zooming by hand, with no library: a transform on a wrapper, pointer
  capture, zoom at the pointer. The mock (board N) holds the logic in about 40 lines.
- How it opens: fitted when the names still read (70% or more), and if not at 100% on
  the steps that run again. With nothing to run again: fitted. The window keeps its
  place and zoom for each workflow.
- Keyboard: each step takes the focus as today. The arrows go along the edges, the
  graph moves to the step in focus, and + − 0 zoom.
- Not colour alone: a step that runs again has a thick edge and a corner mark. The
  kind of an edge is in its label and tooltip.
- The names are never drawn under 11 px. Under that, the names go, except for the
  steps that run again, the selected step and the step under the pointer.
- Add a rule for `prefers-reduced-motion` to `app.css`.
- Measure the layout with a few hundred steps before this ships: the crossing count is
  quadratic, and nobody timed it in the page.

### 7. A node in the centre

- `NodeDetail` moves to the centre. The tree gets the height of its pane.
- The preview of an image: the page reads the coarsest level through the data service,
  as the viewer does. Only for a node that has data. Not when the coarsest level is
  larger than a limit to set: a pyramid of 2 levels can be large.
- The preview of a table: the first rows by range requests. This works for Parquet
  only; the other formats show no preview at first.
- The small picture is a component of its own: step 8 puts it in the step editor.
- "Made with / in the workflow now" is W1. "Its runs" is W3; until then the view
  shows the last run only, which the node record holds today.

### 8. The step editor says its runs

- A line under the title: the last run of the step and the next one, as links.
- "Run N used X" beside a parameter that differs, from the workflow copy of the run.
  Both sides are values as written, so the page can compare them.
- While a run goes on: "Run N is using X. Your edits apply to the next run."
- The example output: the small picture of step 7, for one output of the step, folded
  by default. It shows what exists.
- A time beside the count of jobs: from the times of the jobs of the last run, by step.
  No time when the last run has none for a step.

### 9. A comparison in the centre

Today a comparison of two results (an agent asks with `ask_to_compare`, or the person
opens one) is a page of its own, `/compare/<project>`, and the workspace only shows a
notice with a link (`CompareOffer`). The person leaves the workspace to answer an
agent that waits.

- `show=comparison` puts `Comparison.svelte` in the centre: the two viewers, the switch
  "Labels / Image only" and "Keep A / Keep B" are the ones of today. The two side
  panes stay. The step that made the two labels is outlined at the left; the image and
  its two labels are marked A and B in the tree.
- New on it, "What differs between A and B": each side is a node, a node says the run
  that made it, and a run holds its workflow. The page shows the parameters that
  differ, with `diff.js`, and a link to the Changes view of step 5 with the two runs.
  When a side has no run (a label that a person brought), the block says so and shows
  nothing else.
- The notice above the panes goes. A comparison that waits is in the status line, at
  the right, with who asks and "Open". "Later" puts it aside as today
  (`versions/store.svelte.js`). When several wait, the line says how many and opens
  the history.
- The centre never opens a comparison by itself, as for a run of another. A choice
  does not move the centre either: the view says what was kept.
- The list of the comparisons (the ones that wait, the chosen ones, a new one) is in the
  history: a third kind of row beside the runs and the versions, and a third filter.
  "New comparison" is a button of the history, with the form of `Comparisons.svelte`.
- `/compare/<project>` and `/compare/<project>?id=c3` answer with the workspace of the
  project, on the history or on the comparison: an address that someone kept still
  works. `compareAddress` gives the new address.
- The websocket of the workspace already tells of a comparison that is opened or
  chosen (`stores/live.js`): the view reads again on it. The page of today has a
  second listener of its own, which goes with it.
- Who asks is said with the chip of an agent that the versions have today. Board R
  draws it with a diamond, which is part of a proposal that is not approved: do not
  build the diamond.
- Tests: `compare.spec.js` moves to the workspace; the unit tests of `comparison.js`.

Done when: a person answers a comparison that an agent opened without leaving the
workspace, and no address of `/compare` is a page of its own.

## Server track

### S1. A reason for each step of the plan

The planner decides by the hash of a job (`fractal-engine/.../plan.py`). It never works
out "the parameter changed". It can: for each job that does not exist, find the stale
record of the same task and primary node, and compare the task version, the filled
parameters and the hashes of the other inputs. About 50 lines, returned beside the
effect of the preview, not in the `Preview` of the spec.

- This also gives the per-parameter difference for a node (step 7). The page cannot
  compute it: the provenance holds the parameters with the defaults filled in, and the
  workflow holds them as written.
- A limit: after a delete and a sync, "the output is missing" cannot be told from
  "never ran".

### S2. The jobs of one step in the next run

`StepWork.outcome` already holds it for each primary node. Expose it: about 15 lines.
Add a step filter to the jobs of a run, so that a run of thousands of jobs does not
come whole for one step.

### S3. The runs that made a node

The `jobs` table keeps the rows of every run, but the step and the primary node are
inside the JSON document. Add two columns with an index, and one endpoint. A step whose
id was renamed breaks the match: say so in the view.

### S4. Lighter live updates

Each applied job makes the page read the nodes, the whole run and a preview: two
analyses for each apply, in the process of the loop. Fine at 1k nodes, about 1 s each
at 10k. Skip the preview unless the centre shows the plan, and wait longer between
refreshes during a run.

## Risks

- **A run that takes the centre while the person types.** The step editor is under a
  key block, and a text field commits on change: an unmount loses the text. Step 4 takes
  the centre only after the person's own click on Run, which blurs the field first.
- **A step that disappears under an agent's write** while it is in the centre. The
  theirs/yours guard of today covers the draft; the centre needs a fallback for each
  kind of `show`.
- **Test churn.** About a third of the 42 Playwright tests touch the drawer. The helper
  of step 1 holds most of it; steps 4 and 5 move the rest.
- **The word "compare"** already names a route and a folder. The new view is "changes"
  in the code too.

## Open points

1. The words. The end user of the review did not read these as a biologist would:
   "node", "probes of the scans", "Kept" on the graph of a run (it reads as "not
   deleted"), "data service", "coarsest level". They need a pass with the user before
   step 3 ships.
2. Where the probes of the scans live, if not in the history. (The comparisons of
   results are rows of the history: step 9.)
3. The limit above which an image has no thumbnail, and whether a small PNG from the
   serve program is wanted later. It would add numpy and zarr to a program that imports
   only the standard library today.
4. Whether the outline is forced to its list while the centre shows a graph, so that
   the same graph does not show twice in two directions.

## Later

- A log peek in the status line.
- A note that the user writes on a run.
- Previews of tables that are not Parquet.
- What an agent does and made, said in one way through the page (a proposal, board S
  of the canvas, not approved and not copied here).
- An example output for a value that was not run yet. The page shows what exists; it
  does not guess a result.
