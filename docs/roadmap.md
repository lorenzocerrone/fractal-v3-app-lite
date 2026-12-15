# Roadmap: from proof of concept to a working implementation

The prototype runs the demo story end to end on OME-Zarr 0.5. This page lists what is
missing before someone can trust it with real data, in the order I would do it. Each
phase has a check that says when it is done.

The order follows one idea: first make what exists trustworthy, then put real data
through it, then widen the scope. Phases 1 and 2 are the ones that decide whether the
later ones are worth doing.

A review of each package on 2026-12-04 changed this page. `docs/bugs.md` holds what it
found, each bug with an id; the ids in brackets below are of that file. The review added
phase 0, the grades below, and several items of phases 1, 2, 4 and 5.

## The grades of the review

From 1 to 10, where 10 is a reference implementation for production and 5 works on the
main story with clear gaps.

| package | complete | engineering | follows the spec | robust | can be used again |
| --- | --- | --- | --- | --- | --- |
| `fractal-hash` | 7 | 7 | 9 | 6 | 8 |
| `fractal-predictor` | 7 | 6 | 6 | 4 | 7 |
| `fractal-engine` | 7 | 6 | 6 | 5 | 6 |
| `fractal-runner-local` | 6 | 5 | 5 | 4 | 5 |
| `fractal-disk` | 7 | 5 | 6 | 3 | 4 |
| `fractal-harness` | 7 | 6 | 8 | 5 | 4 |
| `fractal-system-tasks` | 7 | 6 | 6 | 4 | 4 |
| `fractal-task-lib` | 6 | 5 | 7 | 3 | 5 |
| `example-tasks` | 7 | 6 | 8 | 5 | 5 |
| `fractal-app-lite` | 8 | 6 | 8 | 5 | 5 |

Robustness is the weak column in every row. The side of the app (hash, predictor,
engine) does not depend on the OME-Zarr version; the side of the disk is written for 0.5
with no interface between the two.

## Where the prototype is weak today

The table is the state at the review of 2026-12-04, and not the state today. Since then
phase 0 and phase 1 are done, and the scale is measured up to one million records: see
the status of each phase below and `docs/engine-performance.md`. Of the rows below,
"Safety of the data", "Conformance", "Crash safety", "Runner", "Safety of the local
server", "Tests" and "Project" (but for a release) are answered by the two phases.

| area | what is known | what is not known |
| --- | --- | --- |
| Safety of the data | A `..` and an absolute path are refused in the harness, the delete and the clear. | The review removed data in four ways: through the name of a new node in the task library (T1), through the case of `fractal` (D1), through a symbolic link (D2), and through a sync on a damaged dataset document (S2). A path is not normalised before it is a node reference (D3). |
| Conformance | The numbers of the spec pages reproduce for the main story. The selection language is complete. | The engine creates a job (E1) and deletes a node (E2) before an answer is final. `maybe` outputs, `other_outputs`, `has_derived`, anchors, `sibling_of` and `ancestor_of`, and the group "not seen" have little or no test. |
| Crash safety | Delete and apply can run again and give the same ledger; a stored delete is finished by the next run; a kill of the app in a run recovers at the next start. | A clear that stopped is not finished (S1). An error that is not `FrameworkFailed` leaves the run active for ever (E3). A refused user delete blocks every later run (A1). One damaged job result blocks the apply (S3), and one damaged ledger line blocks every system task (D5). The ledger is appended with no `fsync` and no lock (D4, D7, D8). |
| Runner | Jobs run and cancel on one machine. | The runner keeps no process id on disk, so after a restart it reports "the process is gone" for a job that still runs (R2). A cancel ends the harness, and the task goes on writing (R1). No time limit anywhere (R4, HA1). |
| Scale | A plan takes about 0.9 s on 13.8 thousand node records, and grows with their number. A ledger of 50 thousand nodes opens in 0.4 s. | Nothing is measured in the UI or above these sizes. Every preview reads and validates every node record from SQLite, and the UI asks for one on each edit. The `Database` protocol returns whole tables. |
| Tasks | Five synthetic tasks. | No real analysis task has run. Every package shares one environment. The task library returns no warning and does not check what a function returns (T2, T3). |
| UI | The demo story works in a browser. | No UI test. Filters, sources and nested conditions are raw JSON. No way to look at an image. Each component reads one global state, so none can move to another app. |
| Safety of the local server | Binds to 127.0.0.1. The files of the UI and the log of a job cannot leave their folder. | No check of the origin of a request. The request that registers a package runs any program (A2), and two requests write outside the home folder (A3, A4). No body has a type (A6). |
| Tests | 55 tests pass, and the spec numbers are in them. | Four packages have no test of their own: disk, harness, task library and runner (N3). Almost no test gives a bad input. |
| Project | Lint and three test suites, run by hand. | No CI, no type check, no release. |

## Phase 0. Stop the loss of data

Small changes, each with a test that fails today. Until they are in, the prototype
should run on a copy of the data only.

1. **One function for a safe path** in `fractal-disk`, used by every reader and writer
   of the disk side: it normalises, compares `fractal` with no case, and refuses a path
   that a symbolic link takes out of the dataset. The apply, the delete and the clear
   use the path that it returns, and not the path of the document (D1, D2, D3, D9, D10).
2. **The task library checks the name of a new node**, and removes a folder only when it
   is at the place of the new node and inside its parent (T1). The predictor refuses a
   path that is not in its normal form (P6).
3. **The ledger.** An append starts on a new line, a line that is not valid is an error
   with a text and a way to repair, and the repair writes through a rename (D4, D5, D6).
   The `fsync` came in phase 1 (D7). No system task takes a lock (D8): a lock file in
   the dataset is a lock on the side of the user, and it was decided against. The
   records of the server say which request changes a dataset.
4. **A cancel ends the process group**, with a `kill()` after a time (R1, R4).
5. **A user delete that fails is not left stored**, or a request can remove it (A1). The
   loop ends the run on any error, with the text (E3, E4).
6. **The sync changes no document that it cannot read** (S2). The clear finishes a clear
   that stopped (S1).
7. **The API** refuses a package command that is not a name in the `bin` of the tasks,
   and checks the name of a dataset before it writes (A2, A3, A4, R9, R10).

Done when: each bug of "Fix first" in `docs/bugs.md` has a test, and the tests pass.

## Phase 1. Make it trustworthy

Done on 2026-12-08. Each item below has its state, and `docs/bugs.md` has the commit
of each bug.

- Item 1, CI: done.
- Item 2, conformance: done, but for the comparison with the mock of the
  specification. `fractal-spec` ships no mock in its wheel; issue 18 of
  `docs/spec-feedback.md` asks for it. The tests found one more rule that the engine
  broke (E9), and it is fixed.
- Item 3, property tests: done, with hypothesis, for the engine and for the whole
  application on a real folder.
- Item 4, crash tests: done. The story runs with a kill at each of its 428 points in
  one process, and in rounds with real processes and SIGKILL. They found one bug (A15),
  and it is fixed. The 100 rounds passed in a row three times: in CI on Linux and on
  macOS (the commit `8edb728`), and on a Mac after the type check (the commit
  `a429650`). CI runs them each night, on Linux.
- Item 5, the runner after a restart: done.
- Item 6, the guard of the local API: done.
- Item 7, tests for the four packages: done.
- Item 8, refusals: done.
- Item 9, the type check: done, with pyright in CI, in its standard mode. The strict
  mode, and a type for the outcome and for the group of a node in `plan.py`, are not
  done.

Not fixed, each with its reason in `docs/bugs.md`: a lock for two system tasks on one
dataset (D8), a Unicode form of a path (D13), a part of T3, P5 and P6, the manifest
that a user registers (A14), and a kill between the start of a harness and the write
of its process id (R2).

Nothing new for the user; this is the base for everything after.

1. **CI.** Lint, the three suites and the UI build on each push, on Linux and macOS.
2. **Conformance tests from the spec.** Turn each example of the spec pages into a test,
   and run the engine against the spec's mock on the same inputs where the mock covers
   them. Cover the untested parts listed above. Start with the two rules that the engine
   breaks today: no job (E1) and no delete (E2) before an answer is final. The mock is
   right for E2, so it is the first comparison to write.
3. **Property tests of the invariants.** After a complete run, a second run starts no
   job and deletes no node. A sync after any sequence of run, delete and clear returns
   the records the store holds. Apply, delete and clear give the same result when they
   run twice. Generate small random workflows and plates for these.
4. **Crash tests.** Kill the app, the harness and each system task at chosen points, and
   check that the next start and the next run bring the disk and the records back in
   agreement. Add `fsync` to the ledger. Write each job result and each task output
   through a rename, and let the apply refuse one damaged result and go on with the
   others (HA4, S3). A job that fails leaves no Fractal block (HA2).
5. **Runner that survives a restart.** Store the process id and the start time of each
   job in the work folder; find the process again at start (R2). `done` only when the
   job result exists (R3). One limit of workers for the runner, and not for each call
   (R5). The recovery of the app waits for a job that still runs (A5). Put `state`,
   `log` and `command` in the `Runner` protocol, since the app calls them (E7).
6. **Guard the local API.** Refuse a request whose `Origin` is not the app, and check a
   token for requests that change something. Give each body a model of the
   specification, so that a bad body is a 422 with a text and never a 500 (A6, A7), and
   answer 409 for a dataset that is busy (A8).
7. **Tests for the four packages that have none**: disk, harness, task library and
   runner (N3). For each package, tests with bad inputs: the tables of `docs/bugs.md`
   are the list.
8. **Refusals where a traceback is today.** A value that the hash cannot take is a
   refusal of the predictor and an error with a text of the hash (H1, P3, P4). The
   predictor writes a number in a template in one way (P1), checks a template in a
   value (P2) and the type of a value (P5). A time limit for a task (HA1).
9. **A type check** (pyright or mypy) in CI. The review found weak types at each edge:
   `hasattr` to tell two models apart, functions with no annotation, roles and states
   as bare texts.

Done when: CI is green, each bug of `docs/bugs.md` with the severity data loss, wrong
or stuck is closed or has a note that says why not, and the crash tests pass 100 times
in a row.

## Phase 2. Real data

This phase answers the question the prototype cannot: does the model hold on a real
plate with real tasks.

Done on 2026-12-08, and the answer is yes at this size. One CellVoyager acquisition
(CV8000, 2 wells, 3 channels, 9 z planes, 54 files) goes from raw files to a table of
measurements with a converter, a segmentation and a measurement that are not written
for the prototype's own data; a second run starts no job; a new threshold runs the
segmentation and the measurement again and no convert. `tests/test_real_plate.py` is
the check, and it passes with one environment and with one environment for each task
package. On one laptop the scan takes 2.2 s, the run 7.7 s, and a preview 0.004 s on
the 14 node records. The engine, the predictor, the harness and the system tasks
needed no change for it. Each item below has its state.

- Items 1 and 2: done before, see their text.
- Item 3, real tasks: done. `packages/cellvoyager-converter` and
  `packages/basic-analysis-tasks`.
- Item 4, valid OME-Zarr: done with ngio, whose models are the ones of
  `ome-zarr-models`, and with a look in napari 0.10 with `napari-ome-zarr` 0.11: the
  plate and an image open with their three channels and the label.
- Item 5, environments: done in a smaller form. Each task package has its own
  environment, and nothing installs it: see the item.

What the real tasks showed, with the place of each answer:

- A library for OME-Zarr writes a node and the list of its parent in one call, and
  here the list is of the apply. The tasks use the functions of ngio that take the
  folder of the node. Issue 27 of `docs/spec-feedback.md`.
- The writer of the converter also writes a table inside the new image, with its
  list. The task library takes such a node as a new node of the job
  (`written=True`). Issue 28.
- The converter of Fractal v2 hands the description of each image from its first
  task to its second, in a file. The value of a unit cannot hold it: 14 KB for one
  image of 27 files, with a limit of 16 KiB. The task of a unit reads the
  acquisition again. Issue 29.
- A nested model as a parameter works in the manifest, in the check of the server
  and in the task. The form of the UI edits it as JSON.
- Not built: progress of a task, and resources that the local runner reads.

1. **Measure first.** Done on 2026-12-08: see the end of this item.
   Time the preview, the plan and a sync on 1, 10 and 100 thousand
   node records. The review has two numbers: a plan takes 0.9 s on 13.8 thousand
   records and grows with their number, and an apply of 100 jobs on a ledger of 50
   thousand nodes takes 1.6 s. So the plan is over the aim of half a second at the
   size of a few plates, before the store and the UI are counted.
   Measured on 2026-12-07 with `pixi run -e dev bench` (`benchmarks/scale.py`), on one
   laptop with macOS, in seconds. The dataset is `screen` with more wells, after a
   complete run of the workflow with four steps:

   | seconds | 1010 records | 10010 records | 100010 records |
   | --- | ---: | ---: | ---: |
   | preview, new dataset | 0.06 | 0.64 | 12.89 |
   | preview, nothing to do | 0.05 | 0.62 | 7.98 |
   | preview, new parameter | 0.07 | 0.80 | 10.34 |
   | sync, on disk | 0.31 | 5.70 | 52.84 |
   | store, write a sync | 0.01 | 0.13 | 1.32 |
   | store, read the records | 0.01 | 0.10 | 3.01 |

   A preview in the application is "read the records" and then "preview". It is over
   the aim of half a second from about 8 thousand records, and it grows faster than
   the records above 10 thousand. A profile at 10 thousand: about half of a preview is
   the canonical form and the hash in the predictor, one call for each candidate, and
   about a quarter is the index of the records, which writes the provenance of each
   record as JSON. In the sync, the time is the read of one document for each node.
   Not measured: the UI, the apply, a plan in the middle of a run, and a second laptop.
   Measured again on the same day, after three small changes (`9c4b4e8`): a shorter
   way to the hash of a provenance, one shape for each node in a reading, and a pause
   of the garbage collector of Python during a reading and a read of the records:

   | seconds | 1010 records | 10010 records | 100010 records |
   | --- | ---: | ---: | ---: |
   | preview, new dataset | 0.05 | 0.51 | 5.44 |
   | preview, nothing to do | 0.04 | 0.44 | 4.75 |
   | preview, new parameter | 0.05 | 0.61 | 8.32 |
   | sync, on disk | 0.27 | 3.31 | 54.67 |
   | store, write a sync | 0.01 | 0.11 | 1.35 |
   | store, read the records | 0.01 | 0.09 | 1.04 |

   The preview is 1.2 to 1.4 times faster at 10 thousand records and 1.2 to 2.4 times
   at 100 thousand, and the read of the records 3 times at 100 thousand. The sync did
   not change: its two numbers at 10 thousand differ by the state of the file cache.
   What is left of a preview is about 50 microseconds of Python for each candidate,
   with no single large part. The next gain needs a reading that keeps its answers
   between two requests, or another language.
   Measured on 2026-12-08 at one million records: a preview takes 51 to 102 s, and
   nothing fails. `docs/engine-performance.md` holds these numbers, the trials of a
   compiled core and of set operations in the database, and the design of partitions.
2. **Fix what the numbers show.** Not now. Decided on 2026-12-08: the prototype keeps
   the engine in pure Python. It is not expected to go much above one thousand node
   records, and at that size a preview takes about 0.05 s. A faster engine is a later
   feature, after a strict definition of conformance (phase 4, item 5). What waits
   with it: an index of the records that is kept in memory and updated on each write;
   no validation of each record with pydantic on each read; a `Database` protocol that
   can give a part of the records; a compiled core or set operations in the database;
   partitions. Still open at a small size, with a low priority: a store that finds one
   run and the jobs with no apply through a query (A11), a UI that asks only for what
   changed (A13), and virtual scrolling in the node tree.
3. **Real tasks.** Port two or three real tasks to the task library on 0.5: a converter
   for one microscope format, a segmentation and a measurement. `ngio` is the natural
   base for reading and writing the images, labels and tables. This will show what the
   task library lacks: nested parameter models, resources, progress and warnings. The
   review found some of it already, and phase 1 fixed T2, T4 and T6: no warning (T2),
   no check of what a function returns (T3), a parameter check that is wider than the
   schema (T4), a task input that a new field breaks (T6), and poor error texts for
   the author (T7).
   Done: a converter for Yokogawa CellVoyager plates, on the parse of
   `fractal-uzh-converters` and the writer of `ome-zarr-converters-tools`, and a
   threshold segmentation and a table of features on ngio and scikit-image, in 2D and
   in 3D. The task library got `written=True`, the resources of a scan task (T9) and
   the list of a table of an image (T8).
4. **Valid OME-Zarr.** Check what the tasks and the apply write with an external
   validator and a viewer, including the plate metadata and the acquisitions.
   Done with ngio: `tests/helpers/ome.py` opens each plate, well, image, label and
   table of a dataset and reads each list. It runs on the real plate and on the story
   of the example tasks, after a scan, a run and a delete
   (`tests/test_valid_ome_zarr.py`). It found one thing: the example tasks wrote no
   `version` in the plate and in the well. What the disk side writes (the lists, the
   rows and the columns, the acquisitions) needed no change. A write of ngio keeps
   the Fractal block, and a write of the block keeps what ngio wrote. The tables of
   the example tasks are in a format of their own, which no other tool reads.
5. **One environment for each task package.** Decided on 2026-12-08: the task
   packages are installed before the application starts, as in the first Fractal
   Lite, and the application reads a map from the name of a package to the `bin` of
   its environment. `pixi.toml` declares one environment for each of the two new
   packages. The harness and the system tasks stay in the environment `tasks`, and
   the `bin` of the package is first on the path of a job. A runner that creates the
   environment of a package from a pixi or PyPI name, as the spec describes, is a
   later direction: phase 4, item 6.

Done when: one real plate goes from raw files to a table of measurements, a second
run does nothing, and the preview answers in under half a second while editing, at the
size of the prototype.

## Phase 3. Usable every day

Started on 2026-12-08. Each item below has its state.

- Item 5, UI tests: done. Playwright runs in the Google Chrome of the machine, on
  each push in CI on Linux (`packages/fractal-app-lite/ui/tests`): the demo story,
  the editor, a live run with a stop and a failure, the viewer and the paged runs.
  The real plate through the page (`real-plate.spec.js`) runs only on a machine
  with the data: `FRACTAL_REAL_DATA=<acquisition> pixi run -e app ui-test-real`.
  It registers a dataset and the two packages, imports the workflow from a file,
  scans and runs, and finds a table of measurements for each image; 21 s for the
  plate of 2 wells on 2026-12-08.
- Item 1, an apply while other jobs run: done. Note 19 of `docs/spec-notes.md` says
  how. A test holds the last job of a step until a job of the next step started
  (`packages/fractal-engine/tests/test_loop.py`).
- Item 2, live run view: done. The store tells each write as a typed event
  (`fractal_app_lite/events.py`); the websocket of a dataset sends the runs and the
  jobs that changed as their records, and `refresh` for the nodes and the probes. The
  loop writes the counts when jobs end, at most every half second, and the page
  counts the jobs that run. The log panel follows the end of the log of a running
  job (`/api/jobs/{job}/log/part`). A run that stops with an error has a kind,
  `framework` or `application`, and a banner on every page; a stop of the user is no
  error. The text of a failed system task already holds the last lines of its
  stderr. The UI state is split by concern in `ui/src/lib/stores/`. A UI test
  follows a slow run, stops it, and makes the apply fail
  (`packages/fractal-app-lite/ui/tests/live.spec.js`).
- Item 3, workflow editing: done. A condition is a tree of `all of`, `any of`,
  `not`, predicates and filters, and each node of it can be edited as JSON; a
  `has_derived` is edited as JSON only. Filters and sources have their own editors,
  and their rename changes each reference. The id of a step can change: the page
  lists each reference that changes before the rename
  (`ui/src/lib/workflow/refs.js`, with tests for `node --test`). Undo and redo of
  the draft live in the page, a burst of edits within half a second is one change,
  and nothing of it stays after a reload. A workflow goes to a file and comes back
  from one, after a check by the server. A scan has the same rename as a step,
  and a step cannot move above a step that it selects from, also through a filter
  or a source.
- Item 4, look at the data: done, in napari and in the page. A plate, a well, an
  image or a label opens in napari from the dataset pane: the runner starts it from
  the environment `viewer`, and the application only passes the path of the node. A
  UI test uses a fake napari; the reader of `napari-ome-zarr` 0.11 reads the plate,
  the image and the label of the demo. The viewer of the page, vizarr in a window
  of its own, came with the new workspace (below, and `docs/viewer.md`).
- Item 6, runs: reduced to a paged list. The list of the runs reads 50 runs and loads more on
  demand (`GET /api/datasets/{dataset}/runs?limit=&before=`); the store reads a run,
  a page of runs and the job results that wait by SQL queries with indexes (A11).
  Deferred to a later phase: the diff of the workflows of two runs, and the cleanup
  of the work folders of old runs.
- Item 7, three places: started on 2026-12-09, the skeleton is done. The page has an
  address for each place: the projects (`/projects`), one project
  (`/projects/{name}`) and the tasks (`/tasks`). A project is the dataset record of
  the server: one dataset, its workflow and its runs. The workspace of a project
  holds the three in one page: an outline of the scans and the steps with what the
  next run does for each, the editor of the step that the outline selects, the tree
  of the dataset, and the runs in a drawer at the bottom. The step, the node and the
  run of the selection are in the address, so a reload and the back button keep
  them. The run button is on the bar and says what the next run does; a run that
  deletes nodes which no job creates again asks first
  (`packages/fractal-app-lite/ui/tests/workspace.spec.js`). The page enters one
  project at a time: a late answer for a project that the page left is dropped, and
  a draft that waits is saved on the way out.
  The projects are done: a project has a title, a description and three times
  beside its dataset record (note 45 of `docs/spec-notes.md`); the home says how
  big each one is and what its last run did; a new project is a dialog with a
  browser of the folders of the runner, a check by the server while the user
  writes, and a start from nothing, from a file or from another project; a project
  goes to a file and comes back (note 47); two projects never share a folder, and
  a path with a mistake creates no tree of folders (A16, A17); "Activity" on the
  bar shows the runs of every project
  (`packages/fractal-app-lite/ui/tests/projects.spec.js`).
  The workspace is done, pane by pane. The tree of the dataset has a lens: what
  the next run changes, the inputs and the outputs of the step in the editor, the
  nodes of a run. The preview answers each node that the next run creates, as the
  predictor gives it, and the tree holds it before it exists (note 49). The tree
  draws the rows of its window, so a dataset with thousands of nodes scrolls as a
  small one. The record of a node links to its step, its run, the log of its job
  and the nodes that it was made from. The editor of a step is one scroll with
  parts that fold: inputs, parameters, outputs, docs. The runs are four tabs: the
  plan, a run with its jobs, the log of a job, the history. A run shows the
  workflow that it used, the changes since in words, and "Restore this workflow"
  (A13). A narrow window keeps the editor and one pane beside it. The run button
  asks before a run deletes a node that no job creates again, also for the case
  that the preview has in another group (A18)
  (`packages/fractal-app-lite/ui/tests/lens.spec.js`, `history.spec.js`).
  The page of the task packages is done. It lists each registered package with its
  environment, whether the commands of its tasks are there, and the projects that
  use it; the packages that an environment holds and that are not registered, with
  one click to register; and the packages that a workflow names and that are not
  here. A package shows each task with its texts and its parameters. "Unregister"
  removes a manifest, and asks first when a project uses the package. The page
  installs nothing: "Install a task package" says what a user does in a terminal,
  and item 6 of phase 4 is the install itself (note 51, A20 to A22)
  (`packages/fractal-app-lite/ui/tests/tasks.spec.js`).
  The viewer of the page is done, in its second form. The first one was a panel of
  our own under the record of a node: it was hard to see in the narrow pane, and it
  drew a label with an offset (A25), so it is removed. Now the record has the button
  "Open in vizarr", beside "Open in napari": a small window of the browser with
  vizarr on the image and its channels, on a label over its image, or on a plate.
  vizarr is the npm package `@biongff/vizarr` 1.5.0, a React component that the
  window loads and no other page does. (Its first day it was the vizarr of
  hms-dbmi, built from its source with a patch.) The window has one place where a
  later page adds layers, the camera and the clicks to it, for the viewer of
  regions (`docs/viewer.md`, "Where the window adds to vizarr").
  The pixels come from a read-only server of the files of the dataset, a system task
  that the runner starts and that ends when nothing reads from it: the application
  still opens no file of a dataset. No three dimensions, no tables
  (note 52, `docs/viewer.md`) (`packages/fractal-app-lite/ui/tests/viewer.spec.js`).
- The centre pane: done on 2026-12-15 (`docs/centre-pane-plan.md`, pull requests 58
  to 62). The centre of the workspace shows what is selected, one thing at a time: a
  step, the workflow, a run, a node, the history, the changes between two workflows,
  or a comparison of two results. The page says what an agent does, and "Hands off"
  stops its writes and its runs.
- The review of the centre pane by the user, on 2026-12-14, left two lists. The small
  one is a plan: `docs/follow-ups-plan.md` (CI, two points of the explorer, a table
  in CSV, the projects in the MCP). The colours that the user picks for a step are a
  pull request of their own. The large one is items 8 to 11 below: not started, and
  each needs a discussion or a plan with mocks before a line of code.
- The done check, a person who did not write the app runs the real plate from the
  README alone: not done yet. What they stumble on goes here.

1. **An apply while other jobs run.** Apply the results while other jobs run, so that a
   later step starts as soon as its nodes exist. Today the loop waits for the slowest job
   of a plan. The specification allows the two from `v0.1.0a1` (`docs/run.md`, "The
   loop"), and its rules for a delete, a clear and a waiting job result then apply.
2. **Live run view.** Counts that are current during a run, the log of a running job,
   and a clear message for a failure of the framework.
3. **Workflow editing.** An editor for filters and sources, nested conditions, the
   rename of a step with its references, undo, and the import and export of a workflow.
4. **Look at the data.** Open an image or a label from the node tree, in a viewer in the
   page or in napari.
5. **UI tests.** The demo story as a Playwright test in CI.
6. **Runs.** A history that survives many runs, the comparison of the workflow of two
   runs, and the removal of old work folders.
7. **Three places.** A home for the projects, where a project is a dataset with its
   workflow and its runs; a workspace that holds the workflow, the dataset and the
   runs in one page; and a page to manage the task packages.
8. **The lenses of the dataset tree** (Next run, Inputs, Outputs, Run, Show all).
   Settled on 2026-12-15 (pull request 62): the lens picks the nodes that have the
   colour of their step, "None" is "Show all", "Only these" stays. Open: whether the
   switch stays at all. The proposal: no switch; the tree always shows what the next
   run changes, and the inputs are marked only while a binding is edited. The foot of
   the tree ("made again · 47") and "Only these" depend on the answer. A short
   discussion, not a plan.
9. **Projects: creation, tags, search.** A shorter creation (the title and the folder
   first, the rest folded), tags on a project, and a search and a filter of the list.
   One plan with mocks for the three. Tags need a field in the project record.
10. **Copy a step, add an arm, grid search.** The largest of the four. A design comes
    first: what an arm is in the workflow document, how a grid of values becomes
    steps or runs, and how the results are compared (the comparison in the centre is
    a base). Its own plan and its own mocks.
11. **The Tasks page.** A redo in the look of the workspace, with its own mocks and a
    small plan. Until then it keeps the colours that it got through the variables.

Done when: a person who did not write the app completes the story of phase 2 with no
help.

## Phase 4. The rest of the specification

1. **OME-Zarr 1.x** in `fractal-disk`, behind the same interface as 0.5. That interface
   does not exist today: `v05` is a module of functions that the harness, the system
   tasks and the task library call by name, with `"0.5"` compared as a text. The first
   step is to write the interface and move 0.5 behind it, with the delete and the clear
   reading the version of the dataset (S5). The review found no assumption of 0.5 in
   the hash, the predictor or the engine, so they should need no change; if they do,
   that is a finding for the spec.

   The interface is done on 2026-12-10, on its own branch after the place (item 3,
   step 2). `fractal_disk/layout.py` holds the protocol `Layout`, the registry
   `LAYOUTS` (`"0.5"` → the module `v05`) and `layout_of(version)`, which refuses
   another version before any write with the text of S5. The harness, the four
   system tasks, `new_node` and the task library take the layout of the version that
   their input names; `serve` and `folders` take the one of the document in the
   folder. pyright checks that `v05` meets the protocol, and
   `tests/test_boundaries.py` that no package but the registry imports `v05`.
   Nothing changed on disk. What is left for 1.x: a module beside `v05` with the same
   functions and one entry in `LAYOUTS`; the app, which offers 0.5 only when a
   project is created (`plan_dataset`), and the example tasks and the converter,
   which write 0.5.
2. **Foreign nodes and the import**, with the two refusals of the apply that are not
   implemented.
3. **A runner of jobs only, the parts of the app beside it, then Slurm.** Planned on
   2026-12-10, together with item 6. It tests the claim that a runner for a new place
   is small, and the rule that the server opens no file of the dataset.

   **Why.** The app and the server will split. The server creates no environment
   through the runner, and it has a data service of its own, standalone, with its own
   auth. So the runner is the part that the two share, and it must not grow what only
   the app needs, or the runner of the app and the runner of the server diverge.
   Issue 22 of `docs/spec-feedback.md` says the same from the side of the spec: each
   action added to the runner makes "a runner for a new place is small" less true.
   `LocalRunner` holds today much more than jobs:

   | what | methods | the server needs it of the runner |
   | --- | --- | --- |
   | jobs | `run`, `state`, `cancel`, `log`, `log_part`, `system_task`, `command` | yes, the same code |
   | the environment of a package | `bin_of`, `bin_with`, the map of `FRACTAL_LITE_TASK_ENVS` | it needs to read it, from a source of its own |
   | what the environments hold | `environment_status` | no |
   | the data service | `serve`, `stop_serving` | no: a service of its own |
   | the desktop | `open_viewer` (napari), `folders` (the browser of the folders) | no |

   **The split.**

   - **The runner runs jobs, and nothing else.** It keeps the first row, and the app
     and the server share it. It reads the environment of a package from a lookup
     that it is given (`Environments.bin(package, version) → bin`), and never writes
     it: `docs/runner.md` says that the runner stores the environment of each package
     at each version, and not who creates it (note 39). The app gives the lookup of
     the app, the server its own.
   - **The environments, of the app only.** The map, `environment_status`, and later
     the install, the list and the removal (item 6). This part writes what the lookup
     of the runner reads. The server does not use it.
   - **The data service, of the app only.** A page asks only for an address
     (`POST /api/datasets/{dataset}/files`), so its interface is one call,
     `address(dataset, path, origin) → URL`. The app answers with the program
     `serve` and its token, as today; the server with its own service and auth.
     `serve` and `stop_serving` leave the runner.
   - **The desktop, of the app only.** `open_viewer` and `folders` are no jobs.
   - **The place, under all of them.** A small library, not a duty of the runner: start
     a command where the dataset is and give its output as it comes, and forward a
     port. The local place does each with a process of this machine; a place of SSH
     does each over one connection to a login node. The runner starts its jobs on it,
     and submits a job of Slurm with `sbatch` on it. The environments install on it,
     and the data service starts `serve` on it. The transport of SSH is so written
     one time, for the three. The server can use the same library or its own: the
     code of the runner does not change with that choice.

   ```
             the app                              the server
      ┌──────────────────────────┐        ┌───────────────────────────┐
      │ environments (install)   │        │ its own install           │
      │ data service (serve)     │        │ its own service, its auth │
      │ napari, folders          │        │                           │
      └────────────┬─────────────┘        └─────────────┬─────────────┘
                   │ the lookup of the bin              │ the lookup of the bin
                   ▼                                    ▼
          ┌───────────────────── the same runner ─────────────────────┐
          │ run, state, cancel, log, log_part, system_task, command   │
          └─────────────────────────────┬─────────────────────────────┘
                                        ▼
                         the place: a local process | SSH
   ```

   `tests/test_boundaries.py` adds a rule: the package of the runner imports no part
   of the app only. That is what keeps the two runners one.

   Two points are open:

   - `command` starts the program of a package that prints its manifest, at the
     register. It is a probe, not a job, and it is on the runner because it runs in
     the environment of the package. It stays there: the server needs it at the
     register too.
   - `folders`, answered on 2026-12-10: the server assigns the folder of a dataset
     and keeps doing so, so it lists no folder, and `folders` leaves the runner for
     the desktop of the app. It becomes a program on the side of the disk, as
     `serve` is (`fractal-system-task folders <path>`, with the answer of today),
     which the desktop starts on the place: so the app can choose a folder on a
     cluster too, later. Issue 31 of `docs/spec-feedback.md` says so.

   **The data service on a cluster.** The program `serve` (`docs/viewer.md`, "Who
   serves the pixels") runs on the login node, next to the shared file system, and
   not as a job of the queue: a viewer opens on a click, and a compute node is seldom
   reached from outside. It still listens on 127.0.0.1 only, and its token still
   guards it from the other users of the login node. The application relays it:
   `/api/datasets/{dataset}/files/<token>/<path>` passes each request, with its
   range, through the port that the place forwards. So the address is on the origin
   of the application, the page needs no other origin and no CORS, and vizarr, the
   viewer of regions and the explorer stay as they are. To pass bytes is not to open
   a file: the boundary holds. What `serve` needs for it: a `Host` of the relay that
   its check accepts; its life tied to the SSH session in place of `--parent`; its
   port and its token on its output in place of `serve.json`. The relay keeps its
   connections open and may compress (2.9 MB is 0.83 MB with gzip), and it passes a
   range past the end of a file as it is, which vizarr needs for the index of a
   shard. A site that does not allow a process on a login node has other ways, each
   a later choice: the application on the cluster itself, with one tunnel to it; a
   web gateway of the site in front of `serve`; `serve` as a job of the queue, with a
   wait; or storage that already speaks HTTP, with a signed address. This is the
   data service of the app only; the server has its own.

   **The order**, with a check for each step:

   1. Done on 2026-12-10. `LocalRunner` holds the jobs only, and takes the lookup of
      `Environments` (`bin`, `bins`). Beside it, in `fractal-app-lite`:
      `environments.py` (`LocalEnvironments`: the map, its reload, `status`),
      `files.py` (`LocalFiles`: `address`, `stop`) and `desktop.py` (`Desktop`:
      `open_viewer`, `folders`). `folders` is the program `fractal-system-task
      folders`, which the runner starts as a command; the command of the system
      tasks loads its modules only for a system task, so a list of the folders
      starts in about 50 ms. The protocol `Runner` of the engine lost
      `open_viewer`, `serve`, `stop_serving`, `folders` and `environment_status`,
      and `tests/test_boundaries.py` holds the methods of `LocalRunner` to those of
      the jobs. The HTTP API and the page did not change. What it was:
      The split, with nothing new for a user. The map and `environment_status` go to
      the environments, `serve` and `stop_serving` to the data service, `open_viewer`
      and `folders` to the desktop, `folders` as a program of the system tasks; the runner
      takes the lookup of the bin. The tests that exist say whether the move is
      right, and the new rule of the boundary test holds it.
   2. Done on 2026-12-10, on the branch after step 1. The place is
      `fractal_runner_local/place.py`: the interface `Place` and `LocalPlace`, this
      machine. It runs a program to its end or starts one on its own, sends a
      signal to a group, finds a process again by its start time, reads and writes
      the files of the work folders, and forwards a port (on this machine, the port
      itself). The runner, `LocalFiles`, `Desktop` and `LocalEnvironments` take a
      place and reach the machine only through it; the application gives them one.
      `tests/test_boundaries.py` holds it: these four call no program, no signal
      and no file but through the place, apart from `task_environments`, which
      reads the configuration of the application. The place is in the package of
      the runner, and not in one of its own, so that `pixi.lock` does not change;
      the split of phase 5 can move it. Nothing changed for a user. What it was:
      The place, with the local transport only, under the runner, the environments
      and the data service. Nothing changes for a user.
   3. The install, in the environments (item 6), with its record, its log and a
      button on the page of the task packages.
   4. The relay of the data service, against `serve` on this machine. The UI tests of
      the viewer and of the explorer pass through it.
   5. Later: the place of SSH, then the Slurm runner on it. The runner, the install
      and the data service work there once the place does. A note of
      `docs/spec-notes.md` says that the data service is not of the runner.
      `Runner.run` holds the jobs of one whole plan in one call, which Slurm can
      serve by asking the queue inside it. The local runner finds a job again after
      a restart with a process id; a Slurm runner does the same with the id of its
      batch job. `state()` and `log()` of the local runner read the work folder, so
      a place with no shared file system needs them through the place.

4. **Send the open points to the specification.** `docs/spec-notes.md` holds 54;
   each should become an issue or a change upstream, so that a second implementation
   makes the same choices. `docs/spec-feedback.md` holds 35 of them written as issues, on
   `v0.1.0a0` and `v0.1.0a1`: they need a read against `v0.1.0a2`, then someone with
   access to the repository of the specification opens them. Note 1 and note 3 are corrected (N1, N2). Note 1 matters
   upstream: the mock and RFC 8785 give different hashes for each name that is not
   ASCII, so the mock or `docs/node.md` has to change. Add what the review found open:
   the limit of 16 KiB has no owner (H4), and `docs/node.md` and `docs/task.md` do not
   agree on the path key of an exact auxiliary output.
5. **Strict conformance, then a faster engine.** Define what an engine must do to
   conform, with vectors that a second engine must pass. The tests of the engine are
   the start. Only then build a faster engine: `docs/engine-performance.md` holds the
   options, the numbers and the order.

6. **An install of a task package.** Register a package from a pixi or PyPI name, and
   its environment is created at the place. Phase 2 has the half of it: the runner
   starts each job in the environment of its package, from a map that someone wrote.
   What is missing is who writes the map. Planned on 2026-12-10 as a step of item 3:
   the environments of the app write it, and the runner only reads it. The server
   installs in its own way, and its runner reads its own map.

   ```
   POST /api/packages/install  {"source": "pypi", "spec": "<name>==<version>"}
     → the environments of the app, on the place:
         pixi                            an environment in <home>/envs/<name>/<version>/
         <bin>/<command> --manifest      through Runner.command, as at a register today
     ← {name, version, bin, manifest, lock}
     → register_manifest, with the checks of A14 and A20
   ```

   - `FRACTAL_LITE_TASK_ENVS` stays, for an environment that a user installed by
     hand: the environments of the app read it beside what they installed.
   - One environment for each name and version, and no change to it after the
     install. A manifest is registered by its name and its version, and a job keeps
     the name and the version of its task, so a new version is a new environment
     beside the old one, and an old run still names the environment that it used.
     The `pixi.lock` stays beside the environment, and the record of the package
     holds its hash.
   - An install is long and can fail halfway, as a run can: it has a record, events
     on the websocket, its log, and a stop. A failed install registers nothing, and
     its folder goes. A22 holds: no package is replaced while a project that uses it
     changes its dataset, and a new version replaces nothing.
   - With a place of SSH the install runs on the login node, which reaches the
     internet when a compute node does not, into a folder of the shared file system
     that the site names (not the home, for its quota), with the cache of pixi beside
     it. A login node can differ from a compute node in its processor or its CUDA, so
     the install takes where it runs, and a site can give a short job of the right
     partition.
   - An install runs code of others at the place: the scripts of a build, then the
     package itself. On the machine of the user it is what pixi in a terminal does.
     Where several people share the place it needs a gate first: the sources that are
     allowed, or an install by an administrator only. That is decided before the
     button exists.
   - It is not of the specification. A note beside note 51 of `docs/spec-notes.md`
     says what this application chose: the runner reads the environments and does
     not create them, and what the record of an install holds.

## Phase 5. Distribution

1. **Split the packages.** Move the ones other implementations will share (hash,
   predictor, engine, disk, harness, system tasks, task library) to their own
   repositories or to one shared one, with versions and releases. Before the split:
   move the rule of the path key to `fractal-hash` (H3) and pin `rfc8785` (H5); give
   each package a public surface with `__all__` and `py.typed`; move `result_file` and
   `read_job` out of `fractal-disk`, since they are conventions of the harness; let the
   engine take the predictor as an argument. Hash and predictor are ready first, and
   the disk side waits for the interface of phase 4.
2. **A desktop app.** An installer that brings the app and the environment of the tasks,
   with updates.
3. **Documentation** for a user and for a task developer.

## The explorer of feature tables

A static page that opens a Fractal dataset and explores its feature tables, the
successor of fractal-feature-explorer. `docs/explorer.md` holds its design, its
phases with their checks, and what each built phase found; this section lists only
what is left, in the order I would do it.

Built on 2026-12-09 on branch `claude/explorer-dashboard`: the package
`packages/fractal-explorer`, the catalogue of plates, images and tables, the engine
with filters, scatter, histogram, plate heatmap, export and the view in the URL, the
task `plate_table` of `basic-analysis-tasks`, fixtures that the real tasks write, and
a mark on a plate table that is out of date, and the conditions (a CSV given to the
CellVoyager converter, the table by condition, a colour by condition). The catalogue,
the plate table, the heatmap and the conditions were checked on a real CellVoyager
plate (`explorer-test-real`, local).

In the app since 2026-12-09: served under `/explorer/`, "Explore tables" on a plate,
a well or an image, and a new address of the data service asked of the app when the
old one stops (`docs/explorer.md`, "In the Fractal app, as built").

Since 2026-12-09 too: a click on a point opens its object in vizarr, and the tree of
the dataset (`docs/explorer.md`, "The viewer and the tree, as built").

Since 2026-12-10, on branch `claude/explorer-v2`: the core of the explorer is a
package of its own, `packages/explorer-core`, and a second app on it,
`packages/ome-zarr-table-explorer`, explores the tables of plain OME-Zarr 0.4 and 0.5
(Fractal v2 data among it), checked on a plate of the Fractal demos
(`docs/explorer-v2.md`).

1. **Categorical and nullable-boolean columns of AnnData** on real data: categorical
   columns are read on a plate of Fractal v2 (`nanog_prediction`, `well_name`), but no
   test checks their values yet; no real table has a nullable boolean yet.
2. **Later**, as `docs/explorer.md` lists it: OME-Zarr 0.6 and 1.x, a table in parts,
   consolidated metadata for large plates, the tree in pages for very large plates.

## What I would start with

Phase 0, phase 1 and phase 2 are done, on 2026-12-07 and 2026-12-08. What follows
was written before them. The next step is one of the two decisions at the end of
this page: phase 3 for a tool, or phase 4 for the specification.

On 2026-12-10: the app and the server will split, and the runner is what they
share. So item 3 and item 6 of phase 4 are one track: first the runner gives what
only the app needs to parts of the app beside it, then the place under them, then
the install. Its first two steps change nothing for a user and need no cluster, and
Slurm waits. The README is done; the done check of phase 3 waits for a person who
did not write the app.

Phase 0, since each of its bugs can remove data of a user and each fix is small. Then
phase 1, items 1 to 4, and item 1 of phase 2 at the same time. The tests say whether
the engine is right, and the measurements say whether the design holds at the size of a
real screen. If either answer is bad, it changes the plan for everything below it, so
it is cheaper to learn it before building more UI. The review gave a first answer to
both: the engine breaks the rule of the final answer in two places (E1, E2), and a plan
is slower than the aim at 14 thousand records. Both have an answer now: E1 and E2 are
fixed, and the prototype stays at about one thousand records, where the plan is fast
enough.

Two decisions are yours and change the order:

- **Who uses it first.** If the aim is a tool for users, phase 3 moves up. If the aim is
  to test the specification, phase 4 moves up, and the UI stays as it is.
- **Which tasks are real.** Phase 2 depends on which converter and which analysis you
  want to see run first.
