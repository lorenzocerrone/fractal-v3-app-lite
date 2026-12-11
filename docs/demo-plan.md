# The demo: a plan for three days

Written 2026-12-11, after a brainstorm on the app as it runs today (the demo project,
scanned and run, each pane looked at). Nothing of this page is built yet.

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
  whether a person or an agent made it (C5). Added on the same day.
- Two vizarr viewers on one page are fast enough on a laptop, and can be shown on
  site.

## What the brainstorm found

The predictive side of v3 works and is the strong point: the Run button says how
many jobs a run starts, and the tree shows the nodes that a run will create before
they exist. Three things hide it.

1. **The text is in the words of the specification.** "has not probed", "closed",
   "candidates", "primary · auxiliary", "refused cs.", "the counts are not final: a
   step that a selection names is not closed". Lowercase sentences where a label
   would do.
2. **No visual hierarchy.** The three panes have the same small grey text and the
   same weight. The editor in the middle is mostly white space, and the home is one
   line on an empty page.
3. **The editor of a step is a query builder.** A binding of Measure reads
   `related to ▾ image ▾ / derived from ▾ segment · label × + ▾ 1 → 1 ×8`. The
   parameters are 180 px text fields, with the description only in a tooltip, and a
   nested model is JSON.

## The demo story, about five minutes

Everything below serves this story. What the story does not show waits.

1. **The plate.** A biologist opens the project of the real plate. The dataset is a
   plate grid. "Scan raw data", and the wells show what the next run will create.
2. **A person edits.** The editor of the segmentation reads as sentences: "runs once
   per image from Convert", and an example pair of nodes. A change of the threshold
   says under the field: "re-runs 8 Segment nuclei and 8 Measure jobs; Convert is
   kept". Run: the boxes of the graph fill, the wells of the plate fill. "Explore
   results" opens the explorer on the table of measurements.
3. **Claude builds a workflow.** In Claude Code beside the app: "segment the nuclei
   on the DAPI channel and measure their intensity in every well". Claude lists the
   tasks, writes the workflow, previews it, reads the reasons, and fixes it. The
   steps appear in the page as Claude writes them, with "Claude" in the activity
   line of the page. The person presses Run.
4. **Claude asks the expert.** "Which threshold works best?" Claude adds two trial
   segmentations, limited to one well, runs only those, and asks the person to
   compare. The app opens the comparison: the same image, the two labels side by
   side. The person picks one. Claude removes the other trial step (the preview says
   which nodes go), and runs the plate with the chosen value. The versions of the
   workflow show what happened: "before the trials" and "trial: threshold 0.4 or
   0.6" by Claude, "chosen: 0.6" by the person.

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
- "a template of an output can read {unit.name}, …" → gone: `{` in a path field
  offers the names.
- "refused cs." and the other heads of the table of a run → short words, with a
  tooltip.
- "the workflow as a file · export · import…" → a `⋯` menu.
- "show [what the next run changes ▾] ☐ only these" → a segmented control: Next run ·
  Inputs · Outputs · Run N.
- "Select a node to read its record. The arrow keys move in the tree." → an icon and
  "Select an item".

**A2. The visual system.**

- One scale of colours for the states, the same in the chips, the tree, the graph and
  the plate: exists, new, re-runs, queued, blocked, failed.
- One icon for each type of node (plate, well, image, label, table), the same in the
  tree, the graph and the editor.
- A hierarchy: the titles of steps and the Run button are big and dark, the secondary
  text is one step quieter, no small capitals for labels.
- The column of steps at the right of the tree becomes a small chip in the colour of
  the step.
- Transitions when a pane opens, a toast for "saved" with undo, focus rings.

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

- A number with limits: a slider with a field. A short enum: a segmented control. A
  nested object: a group that folds, and JSON only as the way out.
- The description under the field, with the unit when the schema has one.
- A value that is not the default has a dot and "reset". "Show only changed" for a
  task with many parameters.
- **The cost of a change**, under the field that changed: "re-runs 8 Segment nuclei
  and 8 Measure jobs; Convert is kept". It is the preview of the draft, which the page
  has already; this is the moment of the demo that no other tool has.

**A5. The layout of the editor.** Inputs, then a card of the task (name, package,
docs one click away), then the parameters, then the outputs as chips with their
counts ("label · 8 · +8 next run").

**A6. The home.** A card for each project with a small map of its plate and the
result of its last run. With no project, a big "Try the demo".

### B. The dataset and the runs

**B1. The plate view.** A second view of the dataset pane beside the tree: the grid
of the wells (rows × columns), each well in the colour of its state, the same lens as
the tree (next run, inputs, outputs, a run). A click on a well opens it in the tree.
During a run the wells fill as their jobs end.

**B2. Progress in the graph.** During a run each box of a step fills with done/total,
and turns red with a count when a job fails. The graph is there already
(`ui/src/lib/Dag.svelte`); the counts are in the live events.

**B3. Links to the explorer.** "Explore table" on the record of a table node,
"Explore results" at the end of a run and on the card of a project. The server
already serves the explorer at `/explorer`; the link opens it on the dataset, with
the table chosen.

### C. Agents

**C1. The MCP server.** A thin layer over the HTTP API, which has almost everything
already (`fractal_app_lite/api.py`): workflow get and put, preview, packages, nodes,
scan, runs, stop, logs. The tools:

- `describe_dataset`: the types of nodes, how many of each, the plate.
- `list_tasks`, `describe_task`: the tasks, with their arguments and the JSON Schema
  of their parameters.
- `get_workflow`, `set_workflow`: the workflow as the spec has it.
- `preview`: the counts of each step, what the next run creates and deletes, and each
  blocked and refused case with its reason in words. This is the tool that makes the
  agent good: it checks a workflow in seconds and touches no data.
- `run`, `run_status`: a run, also one limited to a subset by a condition.
- `read_table`: a table of results, as rows, for a measure of quality when there is
  one.
- `save_version`, `list_versions`: the named versions of C5, with Claude as the
  author.
- `ask_to_compare`: opens the comparison in the page (C4) and waits for the choice of
  the person.

**C2. The skill.** A short text for Claude Code: the model of a workflow (scan, step,
primary and secondary arguments, defaults, relations, filters), how to read a
preview, and the rules: edit the draft, preview after each change, never start a full
run or a delete without the person.

**C3. The page follows the agent.** Today the page reads the workflow once when it
opens a project, and the server says nothing when it changes: a workflow that an agent
writes is not in the page, and the draft of the page can save over it. So:

- A "workflow changed" event on the websocket of the dataset, with who wrote it.
- The page loads it into the draft. When the person has a draft that is not saved,
  the page says so and does not save over the agent, or the agent over the person.
- Each change of the agent is one step of undo in the page.
- An activity line in the page: "Claude added the step Segment nuclei · preview
  ok". This is how the audience sees that Claude uses the app's tools.

**C4. The comparison.** For two results with no number to tell them apart.

- The trials are in the model already. Two steps of the same task, each with its own
  `label_name` and threshold, and a condition on the primary argument that keeps one
  well. The path of a label is `labels/{label_name}`, so the two labels sit on the
  same image. A later step names its step by id, so Measure does not see the trials.
- The page: one image, the two labels side by side in two viewers whose cameras move
  together (the window of the viewer gives the camera to the page, `docs/viewer.md`,
  "Where the window adds to vizarr"). A switch for the field or the image, and
  "Keep A" / "Keep B".
- The choice goes back to the agent through `ask_to_compare`. The person can also
  open the comparison from the page, with no agent.
- If there is time: a grid of small images (several fields, both labels) instead of
  two viewers.

**C5. Named versions of the workflow.** For people and for agents alike.

- What is there: the server keeps one workflow for each project, and a copy with each
  run. The page has the diff of two workflows in words (`ui/src/lib/workflow/diff.js`)
  and "Restore this workflow" (`ui/src/lib/run/RunWorkflowDiff.svelte`). Undo lives in
  the page only, and nothing of it stays after a reload.
- New: a table of versions on the server: a name, the time, the workflow, and who
  made it, a person or an agent (with the name of the agent). "Save version…" in the
  page, and `save_version` in the MCP server.
- In the page: a list of the versions, each with a mark for a person or for an agent,
  the diff in words against the workflow of now, and "Restore". The copy of a run is
  in the same list, as a version that the run made.
- The agent saves a version before it changes a workflow, so that each experiment of
  an agent has a way back. The trials of C4 are two versions of this kind, so the
  question of how to clean them up has an answer: restore the version before the
  trials, with the chosen value.
- If there is time: the diff of any two versions, not only against the workflow of
  now.

**Showing that Claude is not making it up.** `/mcp` in Claude Code lists the tools
of the app. The skill is a file that the audience can read. Each call of Claude shows
in the activity line of the page, and the numbers of its preview are the numbers on
the Run button.

### D. The demo itself

- The script of five minutes, written first.
- The fixed prompts for the two agent stories, rehearsed.
- A recording of each agent story, in case the live one goes wrong.
- The real plate, and the demo project as the fallback.

## The work in parallel

Git is the orchestrator. Each package of work below is one branch and one pull
request against `main`. A package starts from `main` once the pull requests of all
the packages that it depends on are merged, and not before. Two packages that can run
at the same time never edit the same file: the column "owns" says which files are
whose. So the pull requests of one wave merge in any order, with no conflict.

### The graph

```mermaid
graph LR
  P1[P1 UI foundation] --> P5[P5 step editor]
  P1 --> P6[P6 plate view]
  P1 --> P7[P7 graph and outline]
  P1 --> P8[P8 shell, runs, explorer links]
  P1 --> P9[P9 page follows agent, versions UI]
  P2[P2 server: authors, versions, comparisons] --> P9
  P1 --> P11[P11 comparison page]
  P2 --> P11
  P2 --> P10[P10 MCP: versions and compare]
  P3[P3 MCP server and skill] --> P10
  P6 --> P12[P12 home]
  P4[P4 demo script]
  P5 --> P13[P13 final sweep and rehearsal]
  P7 --> P13
  P8 --> P13
  P9 --> P13
  P10 --> P13
  P11 --> P13
  P12 --> P13
  P4 --> P13
```

### The packages

| id | branch | what (items of "The work") | depends on | owns | size |
| --- | --- | --- | --- | --- | --- |
| P1 | `demo/p1-foundation` | A2: the tokens of colour and type, one scale of states; shared components; the glossary of words of A1 | none | `ui/src/app.css`, new `ui/src/lib/ui/*` (`StateChip`, `NodeIcon`, `Segmented`, `Menu`), new `ui/src/lib/words.js` | ½ day |
| P2 | `demo/p2-server` | The server side of C3, C4 and C5: the author of a write, the event of a workflow, the versions, the comparisons | none | `src/fractal_app_lite/*.py`, `tests/` of `fractal-app-lite` | 1 day |
| P3 | `demo/p3-mcp` | C1 and C2 over the endpoints that exist today: dataset, tasks, workflow, preview, run, logs, tables; the skill | none | new `packages/fractal-mcp/`, new skill folder, `pixi.toml` | 1 day |
| P4 | `demo/p4-script` | D: the script, the prompts, the real plate ready | none | new `docs/demo-script.md` | ½ day, a person |
| P5 | `demo/p5-step-editor` | A3, A4, A5, and A1 for these files | P1 | `lib/workspace/StepEditor.svelte`, `ScanEditor.svelte`, `Section.svelte`, `lib/ParameterForm.svelte`, `Entries`, `Where`, `Glyph`, `Condition`, `Filters`, `Sources`, `RenameId`, `lib/tasks/TaskDoc.svelte`; `ui/tests/editor.spec.js` | 1½ days |
| P6 | `demo/p6-plate` | B1, and A1 for the dataset pane; a pure `PlateGrid` component that P12 uses | P1 | `lib/workspace/DatasetPane.svelte`, `NodeDot.svelte`, `lens.js`, `rows.js`, new `lib/plate/*`; `ui/tests/lens.spec.js` | 1 day |
| P7 | `demo/p7-graph` | B2, and A1 for the outline | P1 | `lib/Dag.svelte`, `lib/workspace/Outline.svelte`, `lib/workflow/layout.js`, `edges.js`; `ui/tests/graph.spec.js` | ½ day |
| P8 | `demo/p8-shell-runs` | B3, and A1 for the bar, the runs and the record of a node | P1 | `lib/shell/TopBar.svelte`, `lib/run/*`, `lib/workspace/WorkflowBar.svelte`, `NodeDetail.svelte`, `EditorPane.svelte`; `ui/tests/workspace.spec.js`, `runs.spec.js`, `history.spec.js`, `demo.spec.js`, `live.spec.js` | 1 day |
| P9 | `demo/p9-follow-versions` | The page side of C3 and C5: load what an agent writes, the activity line, the panel of versions | P1, P2 | `lib/stores/live.js`, `lib/stores/workflow.svelte.js`, `lib/workspace/Workspace.svelte`, `lib/workflow/diff.js`, new `lib/versions/*`; new `ui/tests/versions.spec.js` | 1 day |
| P10 | `demo/p10-mcp-versions` | C1: `save_version`, `list_versions`, `ask_to_compare`, and the author on each write | P2, P3 | `packages/fractal-mcp/` | ½ day |
| P11 | `demo/p11-compare` | The page of C4: two labels side by side, the cameras together, the choice | P1, P2 | new `routes/compare/[name]/`, new `lib/compare/*`, `lib/viewer/*`; new `ui/tests/compare.spec.js` | 1 day |
| P12 | `demo/p12-home` | A6 | P1, P6 | `lib/projects/*`, `routes/projects/+page.svelte`; `ui/tests/projects.spec.js` | ½ day |
| P13 | `demo/p13-sweep` | A1 and A2 on what is left (`lib/tasks/*`, `lib/shell/Activity`, `Notices`, `Dialog`), screenshots, the whole test suite, two rehearsals | all | what is left | ½ day |

The paths of the UI are under `packages/fractal-app-lite/ui/src/` and
`packages/fractal-app-lite/ui/tests/`.

### The waves

- **Wave 1, at the start:** P1, P2, P3, P4, all four at the same time. P1 is small on
  purpose: it unblocks six packages.
- **Wave 2, when P1 is merged:** P5, P6, P7, P8 at once; P9 and P11 also when P2 is
  merged; P10 when P2 and P3 are merged.
- **Wave 3:** P12 when P6 is merged. P13 when everything else is merged.

The longest chain is P1 → P5 → P13, about 2½ days, so the plan has half a day of
room. The second is P2 → P9 or P11 → P13, also about 2½ days. If a package runs
late, what goes first: P12, then P7, then the grid of small images in P11, then the
diff of any two versions in P9.

### The rules of each pull request

- It touches only the files it owns. When a package needs a change in a file that
  another one owns, it asks for it in that package, or waits for its merge.
- A few files are shared, because many packages need a line in them:
  `ui/tests/helpers.js`, `lib/api.js`, `lib/stores/*` other than the two of P9,
  and `routes/+layout.svelte`. A package only adds to them (a new function, a new
  export) and changes no line that is there; it rebases on a conflict. Any other file
  that is not in the table belongs to P13.
- A package that changes a text of the page changes the UI tests that read that text.
  `pixi run -e app test` and `pixi run -e app ui-test` pass before the merge.
- A package uses the words of `lib/words.js` and the components of `lib/ui/`, and
  adds no colour of its own.

### The contracts

P2 builds these, and P3, P9, P10 and P11 are written against them from the start.
So the waves can run at the same time.

- **The author of a write.** `PUT /api/datasets/{dataset}/workflow` reads an
  optional header `x-fractal-author`: an agent sends its name (`Claude`), and a write
  with no header is a person's.
- **The event of a workflow.** The websocket of a dataset sends
  `{"kind": "workflow", "author": {"kind": "person" | "agent", "name": …}, "time": …}`
  after each write that changes the workflow. The page then reads the workflow with
  `GET`.
- **The versions.** `GET /api/datasets/{dataset}/versions` lists
  `{id, name, time, author}`, with the copy of each run as a version whose author is
  `{"kind": "run", "name": "run 3"}`. `GET …/versions/{id}` adds `workflow`.
  `POST …/versions` with `{name, workflow?}` saves one (the workflow of now when
  `workflow` is missing), and reads `x-fractal-author` too. A restore is a `PUT` of
  the workflow: there is no endpoint for it.
- **The comparisons.** `POST /api/datasets/{dataset}/comparisons` with
  `{question, image, a: {label, note}, b: {label, note}}`, where `image` is the path of
  an image and `label` the name of a label in it, gives `{id}`, and sends
  `{"kind": "comparison", "id": …}` on the websocket, so the page offers to open it.
  `GET …/comparisons/{id}?wait=30` answers `{state: "open" | "chosen", choice: "a" |
  "b" | null}`, and waits up to `wait` seconds for a choice. `POST
  …/comparisons/{id}/choice` with `{choice}` records the choice of the person.

## Not in these three days

- A chat inside the app. Claude Code beside the app shows "any agent can drive this"
  better. A small chat drawer on the same MCP server is a later step.
- A smarter "+ step" menu: the agent takes its place in the story.
- A planned failure in the demo, unless a day has room.
- Dark mode, installing task packages from the page, Slurm, several users.

## Answered

- The names of the channels: the page cannot know them yet, since nothing gives the
  app the channels of an image without opening a file. Not in these three days.
- How the trials are named and cleaned up: through the named versions of C5.
- Two vizarr viewers on one page: fast enough on a laptop.
