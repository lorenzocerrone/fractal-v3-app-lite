# The follow-ups of the centre pane review: an implementation plan

Written 2026-12-15. The user reviewed the whole centre pane (pull request 58) on
2026-12-14 and listed what was missing or wrong. The items that touched the centre
pane itself are merged (pull requests 59 to 62). This plan holds the five that are
left and clear in scope. Nothing of this page is built yet. The file and line
references were read on `main` at 9b67121.

No mocks: no step adds a view. Where a step changes what the user sees, its section
says it in words, and "To confirm" below lists the choices that the user did not make
yet.

Not in this plan:

- **Colours that the user picks, for a step and for a scan.** Agreed on 2026-12-15 and
  in work the same day, as a pull request of its own into `main` (63).
- **The lenses, Projects (creation, tags, search), copy a step and grid search, the
  Tasks page.** Each needs a discussion or a plan with mocks first. They are items 8
  to 11 of phase 3 in `docs/roadmap.md`.

## Start here

Five changes with nothing in common but their origin. Each one ships by itself.

| Step | What changes | Who sees it |
|---|---|---|
| 1 | CI runs one time for each push, and a round takes about 6 minutes in place of 13 | The sessions that build |
| 2 | In the explorer, a click on a point of an image table opens its object, also for an image that is in no well | The user |
| 3 | The explorer has the colours and the type of the app | The user |
| 4 | The node view shows the first rows of a table in CSV | The user |
| 5 | An agent creates, edits and removes a project through the MCP | The agent, and the user in the list of what the agent did |

**Decided with the user (2026-12-15):**

- These five are one plan. The four larger items go to the roadmap.
- The colours that the user picks stay out of the plan: they are in work already.

**To confirm, with the approval of this plan.** Each line is what the plan builds
unless the user says otherwise.

1. **macOS leaves the pull requests** (step 1). It runs on each push to `main` and to
   the branch of a plan, and each night. On 2026-12-08 the user took the heavy job off
   macOS and did not ask for more: this goes one step further.
2. **A draft pull request runs no CI** (step 1). CI starts when it is marked ready.
3. **An agent removes a project from the app only** (step 5): its workflow, its
   versions and its runs, as "Remove" does in the page. The folder of the dataset
   stays. "Hands off" refuses it, and refuses an edit. The other choice: no
   `delete_project`, only a person removes.
4. **An agent does not adopt a folder** (step 5). It creates a project in a new
   folder, an empty one, or one that holds a dataset. A folder with other content is
   refused with the reason, and the person adopts it in the page.
5. **Both explorers take the look** (step 3): the one of the app and the one of plain
   OME-Zarr share one style sheet. The selected point of a plot becomes the coral of
   the app, in place of its orange.
6. **A table in CSV says its count of rows only when it is small** (step 4): up to
   1 MB the file is read whole. Above, the page reads its start and says "the first 6
   rows", with no total.

## The order

| Step | What the user sees | Size | Needs |
|---|---|---|---|
| 1 | Nothing | M | |
| 2 | A click on a point of an image table opens its object | S | |
| 3 | The explorer in the look of the app | M | |
| 4 | The first rows of a table in CSV | S | |
| 5 | What an agent did to a project, in the list of the agent | M | |

Sizes are a guess: S is a day or less, M a few days.

No step needs another: the five are ready at the start, and no two of them own the
same file, so five sessions can build them at one time in five clones.

The order of the queue, when more than one step is ready: 1, 2, 5, 4, 3. Step 1 is
first because each later pull request is faster once it is merged.

## How this plan is built

As `CLAUDE.md` says for a large plan, with `/build-step follow-ups <step>`.

- **The branch of the plan:** `plan/follow-ups`, from `main`, made once `main` holds
  this plan **and the colours that the user picks** (pull request 63). That pull
  request changes `api.py`, `application.py` and `store.py`, as step 5 does: a branch
  made before it would meet it at the end. A session that finds no branch of the plan
  on `origin` and pull request 63 still open does not make the branch: it says so,
  and stops. Every step goes into the branch by a pull request. It goes to `main` at
  the end, after the review of the user.
- **The branches of the steps:** the exact names of the table below. The name is the
  claim.
- **The tests of a step:** the ones of its row. All must pass on the rebased branch.
- **The model:** the one of the session, for every step. The review runs on Fable.
- **The review of the user:** one, by hand, at the end. Steps 2, 3 and 4 change what
  a page shows, and none is large.

Paths are under `packages/`. A step owns the new files it adds, the files of its row,
and the tests of what it changes. `fractal-app-lite/ui/src/lib/words.js` and
`pixi.toml` are shared: a step adds to them and changes no line of another step.

| Step | Branch `follow-ups/…` | Owns | Tests | Not in this step |
|---|---|---|---|---|
| 1 | `1-ci` | `.github/*` | The test of the rule of the paths, on a machine; then the runs of its own pull request | What a test checks; a test removed; a retry of a test that fails; the skill `build-step` |
| 2 | `2-explorer-image-row` | `explorer-core/src/lib/*` but `lib/plots/index.js`, `explorer-core/src/components/*`, their tests, the stories and the fixtures of `fractal-explorer/tests` and of `ome-zarr-table-explorer/tests` | `-e explorer`: `explorer-core-unit`, `explorer-unit`, `explorer-test`, `explorer-test-demo`, `explorer-test-tasks`, `ome-explorer-unit`, `ome-explorer-test` | A colour; a new way to place a row |
| 3 | `3-explorer-look` | `explorer-core/src/explorer.css`, `explorer-core/src/lib/plots/index.js`, a new test of the variables | The same as step 2 | The layout, the words, the colours of the categories and the grey of a row with no value, a story, the viewer window |
| 4 | `4-csv-preview` | `fractal-app-lite/ui/src/lib/preview/*`, the words `PREVIEW` of `words.js`, `ui/tests/node-view.spec.js`, a fixture | `-e app`: `ui-unit`, `ui-test` | AnnData; a table in JSON; a sort or a filter of the rows |
| 5 | `5-mcp-projects` | `fractal-mcp/src/*`, `fractal-mcp/tests/*`; in `fractal-app-lite/src/fractal_app_lite/`: the three requests of a project in `api.py`, what they call in `application.py` and in `store.py`, `errors.py`; `fractal-app-lite/tests/test_projects.py`, `test_hands_off.py`, `tests/test_api.py`; the skill `.claude/skills/fractal-workflow/SKILL.md`; `fractal-app-lite/ui/src/lib/agent/*` | `-e app`: `test`, `ui-unit`; `-e dev`: `test` | A project from a file or from another project; tags; a mark in the list of the projects; an event for a project that is removed |

## 1. CI: one run for each push, and a shorter round

**Today.** Measured on run 49507517534 (a pull request into `plan/centre-pane`,
2026-12-15). A round takes 12.8 minutes, and each push to a pull request starts two.

| Job | Time | Most of it |
|---|---|---|
| UI tests | 768 s | The stories in the browser: 753 s, 28 files, one worker |
| macOS | 494 s | The boundary test: 250 s; the crash tests: 74 s |
| Linux | 405 s | The boundary test: 228 s; the crash tests: 56 s; all the rest: about 120 s |
| Explorer | 320 s | The plate of the real tasks: 108 s; the spike fixture: 61 s |

So the round is the stories in the browser, and not the explorer.

**The change**, in `.github/workflows/ci.yml`:

- **One run.** `push` starts CI on `main` and on `plan/**` only. A pull request starts
  it when it opens, when it gets a push, and when it is marked ready. A draft runs
  nothing: the claim of a step, an empty commit and a draft, costs no round.
- **The stories in four parts.** The job of the UI tests becomes four, with
  `--shard=k/4` of Playwright. Each part has its own app and its own home folder, as a
  run has today, so the stories that set a switch for the whole app (`slow`,
  `fail-apply`) still run alone in their app. The pure modules run in one of the four.
  `pixi run -e app ui-test` on a machine does not change.
- **The Linux job in two.** One job for the lint, the types, the tests of the app, of
  the disk side and of the task packages. One for the boundary test and the crash
  tests. If the second still takes more than 5 minutes, the step cuts `tests/` in two
  by its files. No new dependency for this unless the measure asks for one.
- **The explorer job in two.** The explorer of the app (its core, its pure modules,
  the spike fixture, the demo, the plate of the real tasks), and the explorer of
  plain OME-Zarr.
- **macOS.** Not on a pull request. On each push to `main` and to the branch of a
  plan, and each night. The run of a push shows on the last commit of the branch of
  the plan, so the pull request to `main` shows it.
- **Only what changed.** A first job reads the files that the pull request changes
  (`git diff` against its base, no action of a third party) and says which jobs run.
  The rule is a small script of the repository, in `.github/`, that takes a list of
  files: it has a test, on lists of files, that runs on a machine and in the first
  job. So the rule is checked without a pull request for each of its cases:

  | The pull request changes only | Runs |
  |---|---|
  | `docs/**`, `*.md`, `.claude/**` | The first job alone |
  | The three packages of the explorers | The two explorer jobs |
  | `packages/fractal-app-lite/ui/**` | The four parts of the UI tests, the explorer of the app |
  | `packages/fractal-mcp/**` | The two Linux jobs |
  | Anything else: a Python package, `tests/`, `pixi.toml`, `pixi.lock`, `.github/**` | Everything |

  A mix runs the jobs of each of its parts. A push, the night and a run by hand run
  everything. A case that the rule does not name runs everything.
- The first job always runs on a pull request that is not a draft, so that
  `gh pr checks --watch` of the skill always has a check to wait for.
- The crash job of the night, and `concurrency`, stay as they are.

Done when, before the merge: a push to the pull request of this step starts one run;
over three rounds on it the middle one is under 6 minutes; the test of the rule says
that a list of files of `docs/` alone runs no test job. The pull request holds the
table of the times, before and after.

After the merge, since no pull request shows it: the session reads the run that the
merge starts on the branch of the plan. It ran everything, macOS too, and it passed.
The report of the step says so. If it did not, the session stops and tells the user.

## 2. The explorer: a click on a point of an image table

**The bug.** A click on a point of the scatter of an image table says "Row N names no
image of this node", where it should open the object in its image. The explorer is not
of the centre pane: the bug is on `main` since the viewer of the explorer.

**The likely cause**, read in the code and not run yet:

- The explorer reads the image tables of one name as one table, under the key
  `images:<name>`, also when there is one table only (`lib/view.js:24`).
- Each of these tables gets the place of its image (row, column, path in the well),
  but only for an image whose well is in the catalogue (`lib/view.js:52`). An image
  that is in no well gets no place: a plain image, or a node that the explorer opened
  below its plate.
- `imageOf` finds the image of a row by the path of its table, which a key
  `images:<name>` never is, or by that place (`lib/locate.js:34`). With no place it
  answers null.

**The change.**

- First the tests that fail: in `locate.test.js`, a catalogue with one image in no
  well and one with two; a story of the page on an image table of a single image, in
  the explorer of plain OME-Zarr and through "Explore tables" on an image in the app.
- Then the fix. A row of the image tables carries the path of its image, as it
  carries its place today, and `imageOf` reads it first. The place stays for a plate
  table, which has nothing else.
- If the tests show another cause, the step fixes that one, and says so under
  "Deviations".

Done when: the click opens the object in its image for an image table of a plate, of
one image, and of several images in no well; the row that names no image still says
so.

## 3. The explorer in the look of the app

**Today.** `explorer-core/src/explorer.css` has 32 colours of its own, the blue
`#1757ac` ten times, and its own type. `lib/plots/index.js` has seven for the plots,
beside the eight of the categories. The two explorers load this one style sheet.

**The change.**

- The style sheet starts with the variables of the app, with the names and the values
  of `fractal-app-lite/ui/src/app.css`: the neutrals (`--page`, `--card`, `--line`,
  `--edge`, `--band`, `--ink`, `--ink-2`, `--muted`), the petrol, the coral, green,
  amber and red with their soft fills, the sizes of the text and the radii. Every rule
  of the file uses them. No other colour stays in the file.
- A test of the core reads `app.css` and fails when a variable that the two share has
  two values: a later change of the palette of the app does not leave the explorer
  behind.
- What takes which colour, as in the app:
  - The petrol: what is on or chosen (a tab, a switch, a filter that is set), and the
    points of a plot that are kept.
  - The coral: "Export", the main action of the page, and the selected point of a
    plot with no colours by condition, which is orange today. With colours the
    selected point keeps its dark ring.
  - No blue text: a link is dark, with a thin grey underline.
  - Amber, red and green: a warning, an error, a state. As the app uses them.
  - The points that a filter leaves out: the grey of an edge. The grid of a plot: the
    line. The text of a plot: the ink, in the type of the app.
- The eight colours of the categories of a plot stay, and the grey of a row with no
  value: they tell conditions apart, and mean nothing else. A story checks them
  (`fractal-explorer/tests/explore.spec.js:265`), and this step changes no story. The
  swatch of `components/Explore.jsx` has that grey in line, so the file stays whole
  with step 2.
- The pull request has a picture of the page before and after, for each explorer.

Done when: the style sheet and the plots of the two explorers hold no colour that is
not a variable of the app, a colour of a category or the grey of a row with no value,
and their stories pass as they are.

## 4. The first rows of a table in CSV

**Today.** The node view shows the first rows of a table in Parquet. For any other
format it says "No preview: the page reads tables in Parquet, and this one is in CSV"
(`ui/src/lib/preview/table.js:19`). A condition table that a converter writes is in
CSV (ngio's backend `csv`, the file `<table>/table.csv`).

**The change.**

- A table in CSV shows as one in Parquet does: the same box, 6 rows, 7 columns at
  first, and the same menu of the columns.
- The file is read through the data service, as the Parquet file is. Up to 1 MB it is
  read whole, and the line of the facts is the one of Parquet: "24 rows · 5 columns ·
  CSV · 2.1 kB". Above 1 MB the page reads the first 64 kB by a range request, drops
  the last line if it is cut, and says "the first 6 rows", then the columns, the format
  and the size, with no total.
- The reader is a new pure module beside `table.js`, with its tests: a header, quotes,
  a doubled quote, a line break inside quotes, CRLF, a last line that is cut. The
  explorer has a reader of CSV of its own, in another npm package that the page does
  not load: the step writes a small one and does not link the two packages.
- A column goes to the right, as a number does, when none of its cells that were read
  has quotes and each is a number or empty.
- The words for a format with no preview name the two: "the page reads tables in
  Parquet and in CSV, and this one is in AnnData".
- Tests: the pure modules, and the story of the node view, which gets a condition
  table in CSV beside its table in Parquet. The table in AnnData still shows no rows.

Done when: the node view of a condition table of a converted plate shows its rows.

## 5. An agent creates, edits and removes a project

**Today.** The API creates a project (`POST /api/datasets`), changes its title and its
description (`PATCH`), and removes it (`DELETE`). The MCP only lists the projects. The
two last requests do not read who asks: "Hands off" does not cover them.

**The tools.**

- `create_project(folder, title, description, name, check_only)`. The app makes the
  same checks as for a person, and a refusal has its reasons in words. With
  `check_only` the answer says what the request would do, and nothing is written. The
  tool never asks to adopt a folder. The project starts with no step.
- `edit_project(dataset, title, description)`: one of the two at least.
- `delete_project(dataset)`: the app forgets the project. The answer says in words
  that the folder stays, with its path.

**The server.**

- `PATCH` and `DELETE` read the author of the request, as a write of the workflow
  does. While "Hands off" is on, the edit and the removal of an agent are refused with
  the text of `HandsOff`, which says what was refused. A person is never refused by it.
- A project with a run that goes on is not removed, for an agent as for a person
  today.
- An edit of an agent tells the pages that follow the project, as its other actions
  do: one more action, `project`, with what changed.

**The page.** One line in the list of the agent button: "changed the title of the
project", "changed the description of the project", or the two. The line is there
until a reload, as the line of a preview is. The title in the bar
changes as it does today for an edit from another window. A page on a project that an
agent removed says at its next read that the project is not there, as it does today
when another window removes it.

**The texts for the agent.** The instructions of the server and the skill
`fractal-workflow` say: create a project when the person asks for one; never remove a
project that the person did not ask to remove, in words; a removal leaves the files.

Tests: the tools on a real app (`fractal-mcp/tests`): a project in a new folder, a
folder with content refused with its reason, `check_only`, an edit, a removal whose
folder stays, and "Hands off" refusing the edit and the removal with the reason. The
two requests of the API with and without an author. The words of the new action.

Done when: an agent that is asked for a new project on a folder makes it, names it,
and builds its workflow with the tools of today, and a project under "Hands off"
keeps its title and stays in the list.

## Risks

- **A rule of step 1 that skips too much.** A pull request passes with a job that did
  not run, and breaks the branch of the plan. The push to that branch runs everything,
  so the break shows one merge later, and no later than the pull request to `main`.
- **A break on macOS shows after the merge of a step**, for the same reason. The
  session that opens the pull request to `main` reads the run of the last push first.
- **The cause of step 2 is a reading of the code.** The tests that fail come first for
  this reason.
- **The coral on a plot.** It is the colour of the main action in the app. If the
  selected point and "Export" read as one thing on the screen, the user says so at the
  review, and the point takes the ink.
- **An agent removes the project that the person looks at.** The page finds it out at
  its next read, not at once. "Hands off" is the guard for a project that matters.

## Later

- A mark in the list of the projects for one that an agent created.
- An event for a project that is removed, so that its page says so at once.
- A project that an agent starts from a file or from another project.
- The stories in the browser on several workers of one machine: it needs a switch
  `slow` and `fail-apply` for one project, and not for the whole app.
- A preview of a table in AnnData. (Built since, outside this plan:
  `ui/src/lib/preview/anndata.js`.)
