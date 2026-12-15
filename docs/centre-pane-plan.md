# The centre pane: an implementation plan

Written 2026-12-12, after a mock discussion with the user and a review of the mocks by
five roles (end user, UX, accessibility, frontend, backend). Nothing of this page is
built yet. The file and line references come from the reviewers; the main ones were
checked against the code, the others were not.

Mocks: `docs/centre-pane-mocks/`, a copy of the page "Workflow-first" of
https://claude.ai/artifact/XKHaGaCssbherqMrpCyBhH (boards F to S). The user approved
this plan and these mocks on 2026-12-12: a step builds what they show. The comparison
in the centre (board R, step 9) and what the page says of an agent (board S, steps A1
to A6 without A4, and S6) were added the same day, after the user saw that the mocks left them
out, and approved them.

The look: the page "New look" of the same canvas (boards T1 to T10), in the same
folder. The user approved it on 2026-12-13, after many rounds on screen: "this look
becomes the plan". The section "The look" below says its rules, and which board wins
where a T board and a letter board differ.

A reviewer with none of the discussion read the plan on 2026-12-13. The user answered
its questions the same day, and the plan holds the answers: the steps that are ready at
one time no longer share a file, the graph in the look has a step (2), green and amber
are back for done and blocked, the history is the one of board O, and three things that
some boards draw are not built ("take it back" beside a value, "trial", a count by
kind of output). "Where a board is wrong" lists them. A second reviewer read that
revision; its findings are in the plan too. The T boards were then drawn again to
match this text, with a picture of each in `docs/centre-pane-mocks/look/`.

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
  the run by its name ("Run 14"). Nothing switches the centre when a run ends.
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
- Not now (2026-12-13): "take it back" beside one value. The boards that draw it are
  wrong on this point. The restore of a whole workflow stays.
- A comparison of two results shows in the centre, as a run does: the page `/compare`
  goes. The centre never opens one by itself: the status line and the history offer
  it. The list of the comparisons is in the history.
- The person and an agent share the page. The page says what the agent does now and
  what it did, in one place. What an agent made or changed has one mark, a diamond
  and its name: a step, a run, a version of the workflow, a node. What a person made has no
  mark, or "You".
- A write of an agent never moves the centre. A step that it changed says so, with
  "See the changes", "Take it back" and "Seen".
- "Hands off": while it is on, the server refuses the writes and the runs of an agent,
  and tells it why. The agent still reads and previews.
- Nothing new in the database for this, for now: the page says what the server
  already keeps (the author of a run, of a version, of a comparison, and of the last
  write of the workflow). No author for each value, and no table of the actions.
- Not wanted: the page does not tell the agent what the person is editing.
- Workflow-first, not a data browser. Not plate-centric. The three panes and the
  words of today stay.
- The look of boards T1 to T10 (2026-12-13). The steps bring the colour: a step is a
  card with a band in its own colour. The rest of the page is held to the neutrals,
  one petrol, one red, one violet, and a green and an amber for a state. No block of
  long sentences in the page. See "The look". The petrol replaced the blue of the
  boards on 2026-12-14 (the user: the blue was too sharp; of the palettes shown, the
  softest). The same day the violet and the steps went softer, to the weight of the
  petrol, and the tree took the colours of the steps at half (the user: one step
  filled the tree with its colour).
- As little work on the server as possible, and no new surface (2026-12-13): this
  plan is a new design of the page. A view shows what the page has today or what a
  step of the server track gives. What a board draws beyond that is not built.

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
| L | The page of today in the new look | M | 1 |
| 2 | The graph in the new look | M | L |
| 3 | The workflow in the centre, with the plan | M | 1, 2 |
| 4a | A run in the centre, the drawer as one line | M | 3 |
| 4b | A run of another says so in the status line; failures in groups | M | 4a |
| 5 | The history and the changes in the centre | M | 4a |
| 6a | The graph of the centre left to right | M | 5 |
| 6b | The graph in a window that moves and zooms | M | 6a |
| 7 | A node in the centre, with its preview | M | 5 |
| 8 | The step editor says its runs, and shows an example output | M | 4a, S2, 7 |
| 9 | A comparison of two results in the centre | M, the largest | 4b, 6a, 7 |
| W1 | The reasons in the plan, and "made with / now" on a node | S | S1, 3, 7 |
| W3 | All the runs of a node | S | S3, W1 |
| A1 | The button of the agent in the top bar, and one mark for an agent | M | 9 |
| A2 | A step says that an agent changed it | M | A1, 8 |
| A3 | What an agent did stays after a reload, and is in the history | S | A1 |
| A5 | A node says that a run of an agent made it | S | A1, W3 |
| A6 | "Hands off" | S | A3, S6 |
| S1 | A reason for each step of the plan, from the server | M | |
| S2 | The jobs of one step in the next run, from the server | S | S1 |
| S3 | The runs that made a node, from the server | M | S2 |
| S4 | Lighter live updates | S | S3, A2, A3 |
| S6 | "Hands off" on the server and in the MCP tools | S | S4 |

Sizes are a guess: S is a day or less, M a few days.

"Needs" is the whole rule of what can start: a step is ready when every step of its
"Needs" is merged into the branch of the plan and no branch claims it. Two steps that
are ready at one time never own the same file, so they can be built at one time in two
clones. Some "Needs" are there for this reason only: the steps of the server track
are in a chain because they share `api.py`; 6a comes after 5 and 9 after 6a because
each changes a part of `workspace/Workspace.svelte`; 7 comes after 5 because 3, 4a, 5
and 7 change the same stories of the UI tests; 9 comes after 7 because it marks rows
of the tree; S4 comes after 9, A2 and A3 because all change `stores/live.js` and
`stores/workflow.svelte.js`. At the start, 1 and S1 are ready. After 1: L. After L: 2.

The order of the queue, when more than one step is ready: 1, L, 2, 3, 4a, S1, 5, 7, 4b,
6a, S2, 6b, 9, 8, S3, W1, W3, A1, A2,
A5, A3, S4, S6, A6.

## How this plan is built

As `CLAUDE.md` says for a large plan, with `/build-step centre-pane <step>`.

- **The branch of the plan:** `plan/centre-pane`, from `main`, made only once `main`
  holds this plan, its mocks and the skill (pull request #28). Every step goes into it
  by a pull request. It goes to `main` at the end, after the review of the user.
- **The branches of the steps:** the exact names of the table below. The name is the
  claim: a session pushes the branch and opens a draft pull request before it builds,
  and git refuses a second push of the same name.
- **The mocks:** `docs/centre-pane-mocks/`, with a README that says which board is
  which file. A letter board says what is in a view and how it behaves; a T board says
  how it looks and which words show. Every step of the UI track builds in the look.
- **The tests of every step:** `pixi run -e app test`, `pixi run -e app ui-unit`,
  `pixi run -e app ui-test`. A step of the server track also runs
  `pixi run -e dev test`.
- **The model:** the one of the session, for every step. The review runs on Fable.

Paths below are under `packages/fractal-app-lite/ui/src/lib/` for the UI and under
`packages/fractal-app-lite/src/fractal_app_lite/` for the server. A step owns the new
files it adds, the files of its row, and the tests of what it changes.
`tests/helpers.js`, `words.js` and `api.js` are shared: a step adds to them
and changes no line of another step. `app.css` is of step L; 6b adds one rule to it.
A story of the UI tests (`tests/*.spec.js`) is of the step that changes what it tests:
a step edits the lines that its own change breaks, in whatever file they are, and no
other line.

| Step | Branch `centre-pane/…` | Owns | Mocks | Not in this step |
|---|---|---|---|---|
| 1 | `1-centre-key` | `stores/query.js`, `stores/selection.svelte.js`, `workspace/EditorPane.svelte`, the new folder `centre/` with one file for each kind of `show`, the two classes on the rows of `workspace/Outline.svelte` and of `workspace/DatasetPane.svelte`, the four places that open the drawer on a run | none | Anything the user sees: a Back control, a style for the two classes |
| L | `l-look` | `app.css`, `ui/*` (the chips, the buttons, the switches, `states.js`, `ui.test.js`), the rows and the controls of `workspace/Outline.svelte` and of `workspace/DatasetPane.svelte`, `plate/PlateView.svelte` (colours), the look of `shell/TopBar.svelte` and of `run/RunButton.svelte`, the logo, `tests/ui.spec.js` | T1, T2 | A new view, a new word, a control that goes or moves, the graph (2), the step editor beyond its colours (8) |
| 2 | `2-graph-look` | `Dag.svelte`, its call in `workspace/Outline.svelte`, the legend, `tests/graph.spec.js` | T1, T4 | Another direction (6a), the centre (3), moving and zooming (6b) |
| 3 | `3-workflow-view` | `workspace/Outline.svelte` (the title, the List / Graph switch that goes), `run/PlanTab.svelte`, `run/RunButton.svelte`, the new `run/times.js`, `centre/WorkflowView.svelte` | F, T1 | The "Why" column (W1), left to right (6a) |
| 4a | `4a-run-view` | `run/RunDrawer.svelte`, `run/RunDetail.svelte`, `run/JobsTab.svelte`, `run/LogTab.svelte`, the drawer in `workspace/Workspace.svelte`, `openRun` of step 1, `centre/RunView.svelte`, `centre/HistoryView.svelte` (the History tab as it is, until 5), the cards of `workspace/Outline.svelte` during a run | G, T4 | What 4b lists. The History tab moves to the centre as it is: step 5 changes it |
| 4b | `4b-run-start` | `stores/actions.js`, `run/JobsTab.svelte`, the status line of 4a (`run/RunDrawer.svelte`), with the status region in it | G, Q, T3, T4 | The log peek |
| 5 | `5-history-changes` | `versions/*`, `run/HistoryTab.svelte`, `run/RunWorkflowDiff.svelte`, the Versions rail in `workspace/Workspace.svelte`, `centre/HistoryView.svelte`, `centre/ChangesView.svelte` | O, P, T7, T8 | "Take it back" for one value. The table of the comparisons (9) |
| 6a | `6a-left-to-right` | `workflow/layout.js` and its tests, `Dag.svelte` (direction), the centre of `workspace/Workspace.svelte` | F, G, N, T1, T4 | Moving and zooming |
| 6b | `6b-move-and-zoom` | The new window around the graph, inside `Dag.svelte` or a file that only `Dag.svelte` uses: no view changes. `Dag.svelte` (keyboard, marks, names), `app.css` (reduced motion) | N | Stacking of like steps |
| 7 | `7-node-view` | `workspace/NodeDetail.svelte`, `workspace/DatasetPane.svelte`, `centre/NodeView.svelte`, the new preview | H, L, M, T5, T6 | Tables that are not Parquet, "made with / now" (W1), "Its runs" beyond the last one (W3) |
| 8 | `8-step-runs` | `workspace/StepEditor.svelte`, `params/Field.svelte` | M, Q, T2, T3 | A picture of a value that was not run yet. "Take it back" beside a value |
| 9 | `9-comparison` | `centre/ComparisonView.svelte`, the A and B of `workspace/DatasetPane.svelte`, `compare/*`, `routes/compare/[name]/+page.svelte`, `versions/CompareOffer.svelte` and its place in `workspace/Workspace.svelte`, the line of a comparison in the status line, the table of the comparisons in `centre/HistoryView.svelte`, `tests/compare.spec.js` | R, O, T9, T7 | What is in the two viewers. A new mark for what an agent made |
| A1 | `a1-agent-button` | `agent/*`, `shell/TopBar.svelte`, the activity line in `workspace/Workspace.svelte`, the chip of an author in `versions/*`, in the history and in the status line | S, R, O, T10, T7 | A list that outlives a reload (A3), "Hands off" (A6) |
| A2 | `a2-step-changed` | `workspace/Outline.svelte` (the mark), `workspace/StepEditor.svelte` (the notice, the chip of an output), the notice of `centre/WorkflowView.svelte`, `agent/Theirs.svelte`, how the page follows a write of an agent (`stores/live.js`, `stores/workflow.svelte.js`) | S, T10 | A mark beside a value |
| A3 | `a3-agent-log` | `agent/*` but `agent/Theirs.svelte` (A2), what `stores/live.js` does when the page enters a project | S, T10 | A filter "By an agent". The history: its rows have the mark since A1 |
| A5 | `a5-node-authors` | `workspace/DatasetPane.svelte`, `workspace/NodeDetail.svelte` | S, H, T10, T5 | The word "trial", a link that deletes |
| A6 | `a6-hands-off` | The switch in `agent/*` | S, T10 | |
| S1 | `s1-plan-reasons` | `fractal-engine/.../plan.py`, the effect in `application.py`, `api.py` | none | A change of the `Preview` of the spec, anything in the page |
| S2 | `s2-step-jobs` | `plan.py`, `api.py` | none | Anything in the page |
| S3 | `s3-node-runs` | `store.py`, `api.py` | none | Anything in the page |
| S4 | `s4-live-updates` | `stores/live.js`, `stores/workflow.svelte.js` (the preview after an apply), `api.py` | none | |
| S6 | `s6-hands-off` | `store.py`, `application.py`, `api.py`, `fractal-mcp` (`tools.py`, `server.py`), the skill `fractal-workflow` | none | Anything in the page |
| W1 | `w1-reasons-in-page` | `run/PlanTab.svelte` (the "Why" column), `workspace/NodeDetail.svelte` ("made with / now") | F, H, T1, T5 | |
| W3 | `w3-node-runs-in-page` | `workspace/NodeDetail.svelte` ("Its runs") | H, L, T5, T6 | |

A step of the server track changes no file of the page, but S4, which is why it comes
after the steps that change the same two stores. W1 and W3 put its data in
the views, when the step of the server and the steps of the views are merged.

## The look

**After the review of the whole plan (2026-12-14).** The user found the look too muted,
and the colour of a step too weak on its nodes, and chose boards U2-B and U1-C
(`LookAccents.dc.html`, `LookStepColours.dc.html`). Where the text below says
otherwise, this wins:

- The petrol is deeper, `#2c7f89`, pale `#e0f0f2`. "Runs next" is a solid petrol fill
  with white words (on the state of a card, and on the fact "Next run"), no longer a
  pale fill with dark words. Every word and dot of that state is white, also a count
  of what exists or failed: their own colours cannot be read on the petrol.
- The main action is coral, `#c04e33` (`--main`), and nothing else is. The petrol is
  no longer the main action.
- A band of a step is its colour at 16% on white, its line at 40% (`--step-band`,
  `--step-line`). The head of the step editor takes the band, with a line of the
  colour under it.
- The lens of the dataset pane picks the nodes that have colour (the user,
  2026-12-15). A node that the lens picks has its icon white on a small square of the
  full colour of the step that made it, or of the grey of a scan where no step did.
  Every other icon is the grey of a plate. The lens "None" is "Show all": it picks
  every node that a step made. There is no switch "Step colours" (the board U1-C and
  a first build had one, with the band of the step on the whole row: the user found
  the band weak and the bands alike). The mark of the lens at the right of a row
  stays.
- "Only these" is a switch, not a checkbox: it turns a view on or off at once. On is
  the petrol. A value of a form stays a checkbox.
- The contrasts: white on the petrol 4.7 to 1, white on the coral 4.8 to 1.

Boards T1 to T10. The values below are the ones of the boards; step L puts them in
`app.css` as the variables of the page, in place of the ones of today.

**The rules.**

- **The steps bring the colour.** A step has one colour, by its order, in every place:
  the small square and the pale band of its card (in the list and in the graph), the
  icon of the nodes that it made in the tree (there on the nodes that the lens picks, since 2026-12-15:
  the note at the top), its name in a table. The colours of the
  steps have one lightness and one strength, so none is louder than another, and none
  is louder than the petrol. Red, amber and green stay strong: they are few, and they
  must be seen.
- **The rest is held back.** Outside the steps the page has six colours with one
  meaning each:

  | Colour | Value | Means | Where |
  |---|---|---|---|
  | Neutrals, a blue grey | ink `#1d2432`, soft `#5c6471`, edge `#c9ced7`, line `#dde1e9`, band `#f1f3f8`, page `#f4f7fb` | nothing | text, borders, the lines of the graph, kept, queued, deleted |
  | Petrol | `#5b9ba2`, pale `#eaf4f5` | it runs next, or it runs now; and the main action | the border and the state of a card, a value that changed, a node that is made again, the Run button. Changed on 2026-12-14: see the note at the top of this section |
  | Red | `#b02b27` | failed | a word, a count, the line of the log |
  | Violet | `#7a69b9`, pale `#f3f1ff` | an agent | the diamond and its name, its notices, its button |
  | Green | `#2a7347`, pale `#e6f3ea` | done, it exists | the tick and the mark of a state, a notice that something worked |
  | Amber | `#8f5f00`, pale `#fbf0d6` | blocked, a warning | the mark of a state, a notice that warns |

- **Green and amber are for a state** (the user, 2026-12-13: without them, exists,
  queued, blocked and deleted look alike wherever no word is beside the mark, as in
  the plate and in a box of the graph). They are the values of today. They are small:
  a tick, a dot, a well of the plate, a word of a state ("done", "blocked"). Never
  the fill of a card, never a text of more than a word.
- Changed and added are the pale petrol with their word; removed is grey with the name
  struck through.
- **No petrol text.** A link is dark, bold, with a thin grey underline.
- **Selected is a dark border.** Never petrol: petrol is "runs next".
- (Changed on 2026-12-14: see the note at the top of this section.) **"Runs next" is a pale petrol fill with dark text**, on the state of the card. Not a
  solid petrol block.
- **The kind of data is a shape**, at the end of a line of the graph: a dot for an
  image, a ring for a label, a square for a table. A dashed line is another input. The
  legend says all of it.
- **No block of long sentences.** The page of today has places with several long
  sentences one after the other: they go, and nothing more is asked. A label and a
  value where they say it as well ("Edits · next run", for "Your edits apply to the
  next run"). The description of a parameter or of a task is a tooltip, on a click or
  under the pointer. An error, the reason of a refusal, a state and an empty view are
  written in full, in a sentence when they need one. The words of an agent and of a
  log are theirs and stay whole.
- **A view starts with a strip of small facts** (last run, next run, inputs, outputs),
  each a label in small capitals and a value.
- **The rule can be broken where it must.** The Run button was black by the rule and
  looked wrong: it is petrol (coral since 2026-12-14: the note at the top). A session that meets such a case says so under
  "Deviations".

**The steps.** By their order: sand `#b29362`, sage `#7ba57c`, rose `#c2858c`, slate
blue `#799bc6`, terracotta `#c08a72`, olive `#999d67`, mauve `#ba86a3` (2026-12-14: no
teal, near the petrol, and no lilac, near the violet); a scan is `#9ba2ae`. A band is the colour at 9% on white (16% since 2026-12-14: the note at the top), its
lower line the colour at 25%. The eighth step takes the first colour again, and so
on: the name of a step is always beside its colour. (`ui/steps.js` counts eight
today: step L makes it seven, drops `--step-8`, and moves the two tests that say
"again after the eighth".) No second mark for a step, for
now (the user, 2026-12-13).

**The states of today, in the look.** `app.css` has a scale of eight states with a
colour each. In the look:

| State | Colour |
|---|---|
| exists | green |
| new, rerun, running | petrol |
| queued | neutral |
| blocked | amber |
| failed | red |
| deleted | neutral |

The shapes of today stay as they are (`ui/StateChip.svelte`: a full dot, a dashed
ring for new, a hollow ring for deleted; `plate/PlateView.svelte`: its full, dashed
and ghost wells). Step L changes their colours and draws no new shape. Where a word
is beside the mark, the word is the second mark that the review asked for.

**The variables of `app.css`.** Step L keeps every name, so that no other file
changes, and gives the values of the look: `--page`, `--line`, `--ink`, `--muted`
(the soft ink), `--accent` and `--accent-soft` (the petrol), `--refuse` (the red; its
pale stays), `--ok` and `--warn` with their pales (as today), the eight `--state-*`
by the table above, `--step-1` to `--step-7`. `--card`, `--ink-2` and the `--type-*`
of a plate, a well, a collection and "other" stay as they are. Two names are new:
`--edge` (`#c9ced7`) and `--band` (`#f1f3f8`). Three change their meaning:

- `--offer` is the violet of today, and marks the scans and the filters. Violet is
  now an agent only: `--offer` becomes the grey of a scan (`#9ba2ae`, pale the band).
  The violet has two new names, `--agent` and `--agent-soft`, which A1 uses.
- `--type-image`, `--type-label`, `--type-table`: the kind is a shape now. The icon
  of a node in the tree takes the colour of the step that made it, half mixed with
  the grey of a scan, and the grey alone where no step did (changed on 2026-12-15: the note at the top of "The look"). The three names keep their values until step 2: the graph
  reads them until then.
- `--temp` becomes the soft ink.

The ring of the focus stays `--accent`. Other values of the boards, for the places
that use them: the guides of the tree `#d2d8e1`, the row in the centre and a removed
value `#e7ebf2`, the log `#d9dee8` on `#0f141d` with its error `#fb988d`.

**Which board wins.** A T board, for how a thing looks and for the words that show. A
letter board, for what is in a view and for how it behaves, and for the notes that
start with "New:" and "Unchanged:". The text of this plan wins over both. What only a
letter board has is built in the look. What they say differently:

- The list of the steps and the tree have a foot each ("7 steps · runs next · 3",
  "110 nodes · made again · 47"), from the counts that the page has.
- T10 has no mark beside a value, and its list of what the agent did is a popover of
  the button.

**What the page of today has and no board draws.** It stays, in the look, where it
is: the Tasks tab, "v3 lite", undo and redo, the name of the project as a button, the
chip of a save that goes on; in the list of the steps the fold, "add a scan",
"Intermediate" and "Not scanned"; in the dataset the Tree / Plate switch, the lens,
the choice of an argument, "only", the line of the kinds, the sync, the icon of a
type and the word of a role; the filters, the sources, and the import and the export
of the workflow (`WorkflowBar`), above the step editor and above the workflow view.
Two things go: the List / Graph switch of the outline (step 3: the list is at the
left and the graph in the centre, so both show), and the activity line (A1).

**Where a board is wrong.** The user's answers of 2026-12-13. A session does not
build these:

The T boards hold these answers since they were drawn again; the letter boards do not.

- "Take it back" beside a value (M, Q). "Run 13 used 1200" stays, alone.
- "Trial": "trial of Claude · delete the trial" of S. It is no word of the spec. A
  node says the run that made it and who started the run, no more.
- What a card says. Some letter boards write what a step made by kind ("22 labels").
  The page has no such count and none is added. A card says what a row of the outline
  says today, with the words of today: "22 to run", "22 exist", "3 blocked", "No
  input", the failed jobs of the last run, "Intermediate". During a run it also says
  done of total ("13 / 22"), from what the graph has today (step 4a). No "kept".
- "Needs a look · 8 | All · 47" on the jobs of a run (G): the filter is "Failed
  only", as today.
- The notice of a comparison at the top of the history (O): it is in the status
  line (step 9).
- A column or a fact that needs what the page does not have and no step of the
  server track gives (what a past run did to a node, on H and L): not built, and
  said under "Deviations".

Not in the look yet: the scale boards (I, J, K, N) keep the drawing of before; step 6b
builds what N does with the cards of step 2.

## UI track

### L. The look

The page of today in the look of T1 and T2, with no new view and with every control
of today ("What the page of today has and no board draws").

- The variables of `app.css`, by "The variables of `app.css`" above. The names stay:
  about 50 files read them, and none of them changes in this step.
- The links (dark, bold, a thin grey underline), the buttons (the main action petrol,
  the others white with a dark outline), the switches and the chips of `ui/*`.
- The top bar with the logo of Fractal: the file `src/lib/assets/fractal-logo-small.png`
  of fractal-web, copied into the static files of the UI. The boards hold it only as
  text inside the page.
- The list of the steps as cards (the square, the band, the chips of today at the
  right, the foot).
- The dataset as a tree of files: no rule between the rows, the guides of the depth
  stay. The foot.
- The two classes of step 1 get their style: "in the centre" is the dark border, on
  the fill `#e7ebf2` in the tree; "related to it" is the fill alone.
- The plate takes the colours of the states. Nothing else of it moves.
- The step editor takes the colours, the links and the buttons, and nothing else: its
  strip of facts and its descriptions as tooltips are step 8.
- The pages outside the workspace (Projects, Tasks) take the colours through the
  variables, and nothing else.
- Tests: `lib/ui/ui.test.js`, and in `tests/ui.spec.js` the eight colours of the chips
  and the three colours of the icons. The graph, with `tests/graph.spec.js`, is step 2.

Done when: the top bar and the two side panes of the workspace read as those of T2,
with every control that they had, and no test reads a colour that is gone.


### 1. One key says what the centre shows

Today the address holds four keys (`step`, `node`, `run`, `job`), all at once
(`ui/src/lib/stores/query.js`). Nothing says which one owns the centre, and the
workflow, the history and the changes have no key.

- Add the key `show`: `step`, `workflow`, `run`, `node`, `history`, `changes`,
  `comparison` (with the key `comparison` for its id, as `run` has). Add
  `with` for the two sides of the changes. The four keys of today stay: each one is the
  memory of its kind, so "back to the step" finds the step.
- A change of `show` is a place in the history of the browser (`historyMode`): the
  Back of the browser goes back. No Back control in the page: no board has one.
- `EditorPane.svelte` becomes the switch on `show`, whole, in this step: one file in
  `centre/` for each kind (`WorkflowView`, `RunView`, `NodeView`, `HistoryView`,
  `ChangesView`, `ComparisonView`), each one empty and never reached until its step
  fills it. A step that adds a view owns its file and does not touch the switch. With
  no `show`, and with a kind whose view is empty, it is `step`: the app behaves as
  today. `WorkflowBar` shows above the step editor, as today, and above the workflow
  view; above no other view.
- The store says what is "in the centre" and what is "related to it" (the step that
  made the node in the centre, the two sides of a comparison). The rows of the two
  side panes get a class for each, with no style: step L gives them their look.
- One function `openRun` in `stores/selection.svelte.js` opens the drawer on a run.
  The four places that set `drawerOpen` today call it (`stores/actions.js`,
  `workspace/NodeDetail.svelte`, `shell/Notices.svelte`, `workspace/Workspace.svelte`),
  so that step 4a changes the function and none of these files.
- Tests: the unit tests of `query.js`. In `tests/helpers.js`, `drawerTab`,
  `showRuns` and `showWorkflow` (19 calls, in the demo, history, live, real-plate and
  runs stories) become one `show(page, kind)`, still on the drawer.

Done when: every test passes with no change of behaviour, and the address of a page
says what its centre shows.

### 2. The graph takes what it draws, in the look

`Dag.svelte` reads the draft and "the active or the last run" by itself, and one
derived value holds both the layout and the state, so the layout runs again at each
live update.

- Props: `workflow`, `progress`, `marks` (changed, added), `direction`.
- Two derived values: the layout reads the structure only; the state is laid over it.
- The outline keeps calling it with the draft and the run of today, top to bottom,
  until step 3 puts it in the centre.
- The look, as T1 draws it: a step is the card of the list (the square, the band,
  the state), a scan is the grey card. Selected is the dark border, "runs next" the
  pale petrol fill. A dashed line is another input. A card says what the card of the
  list says.
- The shape at the end of a line (a dot, a ring, a square) is the type of what goes
  through it, which the page knows from the catalogue of the tasks. It takes the
  place of the arrowhead. A line with no type keeps its arrowhead.
- What the graph has today and T1 does not draw stays, in the look: the dotted line
  of a condition or a filter, and the badge of a problem.
- During a run a card says done of total as text ("13 / 22"), as T4 draws it, from
  the numbers that the graph holds today for its bar and its tooltip.
- The legend of T1, under the graph: the lines (with the dotted one), the shapes, the
  states.

Done when: the outline graph is the one of T1 turned top to bottom, and a live update
no longer runs the layout.

### 3. The workflow in the centre

- The title "Workflow" of the outline can be selected.
- The centre shows the strip of facts, the graph of step 2 and `PlanTab`. The count on
  the Run button opens this view. The graph is top to bottom until 6a.
- The List / Graph switch of the outline goes, with the graph of the outline: the
  list is at the left and the graph in the centre. The stories of `tests/graph.spec.js`
  move to the centre, and so does the line of `tests/live.spec.js` that uses the
  switch. The Plan tab of the drawer stays until 4a.
- `PlanTab` keeps the rows and the columns of today, in the look of the table of T1,
  with one new column, "Time".
- The times: `run/times.js` gives a time for a count of jobs, from the times of the
  jobs of the last run, by step, and nothing when the last run has none. It shows on
  the Run button, in the strip of facts and in the column "Time". Step 8 uses the
  same file in the step editor.
- The words of this view are the words of today. The pass on the words with the user
  (open point 1) is part of the review at the end, and holds back no step.
  The "Why" column of the mock is W1. Until then the plan says what it says today.
- The plan keeps the deleted nodes and the blocked and refused jobs that it shows today.
- A plan shown while a run goes on says so: the server computes it on records that the
  run is still changing.

### 4. A run in the centre, and one status line

Two steps. **4a**: the first two points, the centre for a run that the person starts
in this page, and the tests. **4b**: the rest.

- `RunDetail`, `JobsTab` and `LogTab` move to the centre nearly as they are: they read
  the stores, not props.
- The run view has, above the jobs, the strip of the counts and the graph of step 2
  with the progress of the run, as G and T4 draw it. The cards of the list at the
  left say done of total while the run goes on.
- The History tab goes to `centre/HistoryView.svelte` as it is, and the Plan tab goes:
  the workflow view has the plan since step 3.
- The drawer becomes one line: the run, its state, done of total, the failed count, and
  a selected state when the centre shows it. `data-kind` stays on it for the tests.
- Take the centre only for a run started in this page (`stores/actions.js` already
  knows this for the drawer: 4a makes `openRun` of step 1 set `show=run`, so that Run
  always opens something). For another run (4b): the status line, with who started it
  (the chip of an author of today, until A1) and a link with its name ("Run 14").
- Do not move the focus. Announce "Run N started" in a polite status region; the
  workspace has none today. 4b puts it in the file of the status line.
- "Failed only" stays, as today. Under it, the failed jobs are in groups by their
  error message: a row with the message and the count, above its jobs, in the same
  table. No board draws the groups.
- No button "Run again what failed": the Run button already runs what failed.
- The confirmation before a run deletes nodes stays as it is.
- Tests: the helper of step 1 takes most of it. The rest is where a story asserts the
  drawer itself: `lens.spec.js`, `workspace.spec.js`, `projects.spec.js`, `demo.spec.js`
  and `real-plate.spec.js`.

### 5. The history and the changes

Board O says what is in the history; T7 says how it looks.

- One list in the centre: the saved versions and the copy of each run, the newest
  first. `GET /versions` already gives both; `Versions.svelte` already says "N changes
  since". The columns: what, by, state, started, time, done, failed, deleted, against
  now. "Deleted" is of `HistoryTab` today and of O; T7 left it out. "By" has the chip
  of an author that the versions have today, until A1. The Versions rail of
  `Workspace.svelte` goes.
- The last column is "Against now": how many changes between the workflow of the row
  and the workflow of now ("same", "4 changes"). It opens the Changes view with the
  two. It needs the workflow of each row: compute it for the rows in view only.
  Nothing says what changed against the row before.
- A row of a run opens the run. A row of a version opens its changes.
- Under the list, the probes of the scans, as a table of their own with the columns
  of O (state, ended, new, changed, same, not seen), from what the History tab shows
  today.
- The Changes view: the list of `RunWorkflowDiff` and `diff.js`, and the graph of step
  2 with the marks. A removed step is listed beside the graph.
- Restore already sends `If-Match` (`versions/store.svelte.js`, through `saveNow`).
  Add a test of the refusal: a restore over a write that an agent just made must say
  so and change nothing. Offer "Restore" only when one side is the workflow of now.
- The cost of a restore: `POST /preview` with the old workflow and `new: true`.
- The comparisons of results get a third table here in step 9; until then the notice
  above the panes and the page `/compare` stay as they are.

### 6. Left to right, moving and zooming

Two steps. **6a**: the first two points. **6b**: the rest.

- The centre must not scroll while it shows a graph, and the editor's `max-width` must
  not hold the graph.
- `layout.js` gets `direction`. It is not a quarter turn: the distance between ranks
  becomes the width of a box plus a channel, the ports spread over a side of 30 px and
  not of 118 px, and the arrowheads and badges point right. The 8 tests of
  `layout.test.js` get a mirror. Top to bottom stays in the code, with its tests: no
  view uses it after this step.
- Moving and zooming by hand, with no library: a transform on a wrapper, pointer
  capture, zoom at the pointer. The mock (board N) holds the logic in about 40 lines.
- How it opens: fitted when the names still read (70% or more), and if not at 100% on
  the steps that run again. With nothing to run again: fitted. The window keeps its
  place and zoom for each workflow.
- Keyboard: each step takes the focus as today. The arrows go along the edges, the
  graph moves to the step in focus, and + − 0 zoom.
- Not colour alone: a step that runs again has a thick edge and a corner mark, beside
  the pale petrol of step 2. The kind of an edge is in its shape, its label and tooltip.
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
- The preview of a table: the first rows by range requests, read in the page. It
  needs a small reader of Parquet as a new package of the UI (`hyparquet`, or one
  like it: the session checks its size and its licence, and names it under
  "Deviations"). Nothing on the server. The other formats show no preview at first.
- The small picture is a component of its own: step 8 puts it in the step editor.
- "Made with / in the workflow now" is W1. "Its runs" is W3; until then the view
  shows the last run only, which the node record holds today.

### 8. The step editor says its runs

- A strip of facts under the title, as T2: the last run of the step and the next one,
  as links.
- The description of a parameter and of the task becomes a tooltip, on a click or
  under the pointer, in place of the text under each field.
- "Run N used X" beside a parameter that differs, from the workflow copy of the run.
  Both sides are values as written, so the page can compare them.
- No "take it back" beside it.
- While a run goes on: "Run 14 · uses 1000" and "Edits · next run", as T3 writes it.
- The example output: the small picture of step 7, for one output of the step, folded
  by default. It shows what exists.
- A time beside the count of jobs of the step editor, from `run/times.js` of step 3.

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
- The list of the comparisons (the ones that wait, the chosen ones) is in the
  history, as O and T7 have it: a third table, under the scans, with the question, who
  asks and the state. "New comparison" is a button at the head of this table, with the
  form of `Comparisons.svelte`.
- `/compare/<project>` and `/compare/<project>?id=c3` answer with the workspace of the
  project, on the history or on the comparison: an address that someone kept still
  works. `compareAddress` gives the new address.
- The websocket of the workspace already tells of a comparison that is opened or
  chosen (`stores/live.js`): the view reads again on it. The page of today has a
  second listener of its own, which goes with it.
- Who asks is said with the chip of an agent that the versions have today. Board R
  draws it with a diamond: that mark is step A1, not this one.
- Tests: `compare.spec.js` moves to the workspace; the unit tests of `comparison.js`.

Done when: a person answers a comparison that an agent opened without leaving the
workspace, and no address of `/compare` is a page of its own.

## The person and an agent in one page

Steps A1, A2, A3, A5 and A6, with S6 of the server track. Board S shows all of them
at once. There is no A4 and no S5: they were an author for each value and a table of
the actions, which the user set aside for now (see "Later").

What is there today: the server keeps the author of each write of the workflow (the
last one only), of each run, version and comparison (`authors.py`). It tells the pages
what an agent did (`Application.tell`), and keeps none of it. The page says the last
action in a line above the panes (`agent/ActivityLine.svelte`), which a reload empties.
`agent/Theirs.svelte` holds a write of another while the person has an edit that is
not saved. The name of an agent is what its requests say: this is no login, and
nothing here is a protection against a program that lies.

### A1. The button of the agent, and one mark

- One component for the mark of an agent: a diamond and its name, in one colour of its
  own. The name is always written: the colour and the shape are never the only sign.
  It takes the place of the accent chip of `Versions.svelte`, and goes on the rows of
  the history, on the run of the status line ("started by Claude"), and on a comparison.
- A button in the top bar of a project, there only when an agent did something in it,
  as the line of today. It says what the agent does now, in a few words: "waits for
  your choice" while a comparison of its own is open, "run 14 goes on" while a run that
  it started is active, else its last action and when.
- The button opens a list: what the agent did, the newest first, each line with a link
  to what it made (the run, the changes, the comparison). The list is the one of
  `agent/activity.svelte.js` in this step: A3 fills it after a reload.
- The activity line above the panes goes. The button is a control with
  `aria-expanded`; a new action is announced in the polite status region of step 4b.

Done when: one glance at the top bar says whether an agent works in the project and
on what, and an agent has the same mark wherever the page names it.

### A2. A step says that an agent changed it

- A write of an agent while the person has no edit of their own is followed by the page
  as today. New: it never changes `show`, and the steps that it changed get the mark in
  the list at the left ("Claude changed it · 17:38").
- The step editor of such a step has a notice: what changed (`writeWords`), "See the
  changes" (the Changes view, between the workflow before the write and now), "Take it
  back" (the values of before, for this step, sent with `If-Match`), and "Seen", which
  removes the notice and the mark.
- The page knows the workflow before the write from what it held. After a reload it
  knows only what the server keeps, the author and the time of the last write: the
  notice then says "Claude changed the workflow at 17:38" on the workflow view, with
  no list of the changes and no "Take it back".
- "See the changes" gives the Changes view the two workflows through `with`, as any
  other caller: A2 does not change that view.
- A step that an agent added, and a step that it removed while it was in the centre:
  the first has the mark, the second falls back to the workflow view with a notice
  (the risk "a step that disappears").
- `Theirs.svelte` (an edit of the person that is not saved) stays as it is, with the
  mark of A1.
- An output of the step that a run of an agent made has the mark of A1 and the run
  ("◆ Claude · run 14"). No word "trial" and no link that deletes.

Done when: a person who comes back to a step that an agent changed sees what changed
before anything else, and undoes it in one click.

### A3. What an agent did stays

No change of the server. After a reload, the list of the button is made again from
what the server keeps with an author: the runs, the saved versions, the comparisons,
and the last write of the workflow. The previews and the earlier writes are in the
list only while the page that saw them is open. The history already has the mark of
A1 on these rows, in its column "By". No new filter.

### A5. A node says that a run of an agent made it

A node knows the run that made it, and a run has its author: no change of the server.
The tree has the mark beside such a node, and the node view says "made in run 14,
started by Claude". Board S writes "trial": it is no word of the spec, and the page
does not use it. Nothing here deletes a node.

### A6. "Hands off"

Needs S6 and A3. A switch at the foot of the list of the button: "Hands off · Claude may read,
not change or run". While it is on the button says so in place of the last action. It
is of the project, not of the window: a reload and a second window show it.

## Server track

### S1. A reason for each step of the plan

The planner decides by the hash of a job (`fractal-engine/.../plan.py`). It never works
out "the parameter changed". It can: for each job that does not exist, find the stale
record of the same task and primary node, and compare the task version, the filled
parameters and the hashes of the other inputs. About 50 lines, returned beside the
effect of the preview, not in the `Preview` of the spec.

- This also gives the per-parameter difference for a node (W1). The page cannot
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
refreshes during a run. It comes after 9, A2 and A3, which change what the same two
stores do on a message.

### S6. "Hands off"

- One flag for each dataset, set by a request of a person only (a request with the
  header of an agent is refused).
- While it is on, a request of an agent that writes the workflow, restores a version
  or starts a run is refused, with a reason that says the person asked for it. Reads,
  previews, a version that it saves and a comparison that it opens still work: none
  changes what the person has.
- The websocket tells the pages when the flag changes.
- The MCP tools give the reason to the agent as it is, and the skill
  `fractal-workflow` says what to do then: stop, and tell the person.
- A run of the agent that goes on when the person sets the flag is not stopped: the
  button of A1 says it, and the person stops it as any run.

## Risks

- **A run that takes the centre while the person types.** The step editor is under a
  key block, and a text field commits on change: an unmount loses the text. Step 4 takes
  the centre only after the person's own click on Run, which blurs the field first.
- **A step that disappears under an agent's write** while it is in the centre. The
  theirs/yours guard of today covers the draft; the centre needs a fallback for each
  kind of `show`.
- **Test churn.** About a third of the Playwright tests (16 files) touch the drawer (`real-plate.spec.js` is skipped without `FRACTAL_REAL_DATA`). The helper
  of step 1 holds most of it; steps 4 and 5 move the rest.
- **The word "compare"** already names a route and a folder. The new view is "changes"
  in the code too.

## Open points

1. The words. The end user of the review did not read these as a biologist would:
   "node", "probes of the scans", "Kept" on the graph of a run (it reads as "not
   deleted"), "data service", "coarsest level". They need a pass with the user at the
   review of the end. Until then every step keeps the words of today.
2. The limit above which an image has no thumbnail, and whether a small PNG from the
   serve program is wanted later. It would add numpy and zarr to a program that imports
   only the standard library today.

Settled on 2026-12-13: the probes of the scans are a table of the history, as on O.
The outline is always the list. Nothing is named a trial. The contrast of the look was
measured: every pair of text is above 4.5 to 1 (the lowest: the soft ink on a line,
4.56, and on the pale petrol, 5.33), but two, the price of the softer look that the
user chose on 2026-12-14: the white words of the main action on the petrol, 3.2 to 1,
and the name of an agent in the violet, 4.6 on white, 4.3 on the page and 4.1 on its
pale violet. The ring of the keyboard, in the petrol, is 3.2 to 1 on white and 2.9 on
the page. The squares of the steps are near 3 to 1 on white, which is enough for a
mark that has the name beside it. The closest two colours of steps are the third and
the seventh.

## Later

- "Take it back" beside one value.
- A log peek in the status line.
- A note that the user writes on a run.
- Previews of tables that are not Parquet. (Built since, outside this plan: CSV and
  AnnData, `ui/src/lib/preview/`. A table in JSON has none.)
- Who set each value last, with the value of before and "take it back" beside it. It
  needs the server to compare each write with the one before and to keep the result.
- A table of all that an agent did (each write, each preview), so that the list of
  the button is whole after a reload.
- An example output for a value that was not run yet. The page shows what exists; it
  does not guess a result.
