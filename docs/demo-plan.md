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

## Three days

- **Day 1.** The editor of a step (A3, A4, A5) and the words (A1). The most visible
  part of the page.
- **Day 2.** The MCP server, the skill, the page that follows the agent and the
  named versions (C1, C2, C3, C5): the three share who wrote a workflow. The plate
  view (B1).
- **Day 3.** The comparison (C4), the explorer links (B3), the progress in the graph
  (B2), the visual system and the home (A2, A6), and two rehearsals (D).

If a day runs late, what goes first: the home (A6), then the progress in the graph
(B2), then the grid of small images of C4, then the diff of any two versions in C5.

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
