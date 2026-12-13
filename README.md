# fractal-v3-app-lite

A prototype of a local Fractal app on the
[Fractal v3 specification](https://github.com/fractal-analytics-platform/fractal-v3-spec),
tag `v0.1.0a2`. The specification gives the documents and the shapes (`fractal-spec`); this
repository implements the components, one package for each, and an app on top.

Status: a prototype. OME-Zarr 0.5 only. Phases 0, 1 and 2 of `docs/roadmap.md` are
done: the known ways to lose data are closed, tests kill the app and the disk side
at each write, and one real plate goes from raw files to a table of measurements.
Phase 3, an app for every day, is built: its check, a person who did not write the
app runs the real plate from this README alone, is still to do. See "Milestones" and
"What is not here".

## Packages

Each boundary between two packages is a JSON document of `fractal_spec.models`.

| package | component of the spec | depends on | status |
| --- | --- | --- | --- |
| `fractal-hash` | the rules of the hash, scheme 1 | `fractal-spec` | done |
| `fractal-predictor` | predictor | `fractal-hash` | done |
| `fractal-engine` | engine: selection, plan, preview, counts, loop | `fractal-hash`, `fractal-predictor` | done |
| `fractal-runner-local` | runner for the local machine | `fractal-spec` | done |
| `fractal-disk` | the dataset on disk: documents, lists, ledger | `fractal-hash` | done, 0.5 |
| `fractal-harness` | harness | `fractal-hash`, `fractal-disk` | done, 0.5 |
| `fractal-system-tasks` | apply, delete, clear, sync | `fractal-hash`, `fractal-disk` | done, 0.5 |
| `fractal-task-lib` | task library | `fractal-disk` | done, 0.5 |
| `example-tasks` | a task package, on synthetic data | `fractal-task-lib` | done |
| `cellvoyager-converter` | a task package: Yokogawa CellVoyager plates | `fractal-task-lib`, `fractal-uzh-converters`, `ome-zarr-converters-tools` | done, 0.5 |
| `basic-analysis-tasks` | a task package: a segmentation, a measurement, a classification | `fractal-task-lib`, `ngio`, `scikit-image` | done, 0.5 |
| `image-processing-tasks` | a task package: projection, registration, smoothing, quality control | `fractal-task-lib`, `ngio`, `scikit-image`, `scipy` | done, 0.5 |
| `cellpose-tasks` | a task package: a segmentation with Cellpose-SAM | `fractal-task-lib`, `ngio`, `cellpose` | done, 0.5 |
| `fractal-app-lite` | the part of the server, HTTP API, UI | `fractal-engine`, `fractal-predictor`, `fractal-runner-local` | done |
| `fractal-mcp` | not of the spec: an MCP server over the HTTP API, for an agent | none (`httpx`, `mcp`) | the tools of C1 of `docs/demo-plan.md`, without versions and comparisons |
| `fractal-explorer` | not of the spec: a static page that explores the feature tables of a dataset | none (React, Vite) | done, 0.5 |
| `fractal-roi-viewer` | not of the spec: the regions of a ROI table over its image, on a page of its own | none (`@biongff/vizarr`) | done, 0.5 |

Two sides never import each other, and `tests/test_boundaries.py` checks it:

- **the app** (`fractal-engine`, `fractal-runner-local`, `fractal-app-lite`) opens no file of
  a dataset,
- **where the dataset is** (`fractal-disk`, `fractal-harness`, `fractal-system-tasks`,
  `fractal-task-lib` and the three task packages) knows no engine and no database.

The runner starts the harness and the system tasks as commands, and imports neither.

## Run

```
pixi run -e app build-ui  # build the UI one time (SvelteKit, static files)
pixi run -e app serve     # the API and the UI on http://127.0.0.1:8765
```

The page opens on the projects. A project is one dataset with its workflow and its
runs, with a title and a description. With no project yet, the page lists the demo
projects. "Nuclei of cardiomyocytes" writes a CellVoyager plate of 8 wells made from
the sample image of ngio and a workflow that converts, segments and measures it with
the real tasks: it needs the environments `cellvoyager-converter` and
`basic-analysis-tasks` (`pixi install -e cellvoyager-converter -e
basic-analysis-tasks`), and the page says so when they are missing. "Engine test"
writes synthetic blobs with the example task package, for a test of the engine. "New
project" asks for a title and for the folder of the dataset, which you choose in a
browser of the folders: a new folder, or a folder that holds a dataset already. Its
workflow starts from nothing, from a file, or from another project. A project can be
exported as a file: its title, its description and its workflow, and no data.

The page of a project holds the three at the same time: an outline of the workflow on
the left, the editor of one step in the middle, the tree of the dataset on the right,
and the runs in a drawer at the bottom. The button on the bar says what the next run
does. Then: "scan now", Run, change a parameter and read on the button and in the
outline what a second run does.

- **The tree of the dataset** answers one question at a time with its marks ("show"):
  what the next run changes, what the step in the editor takes, what it made, or what
  a run made. A node that the next run creates is in the tree before it exists. The
  record of a node links to its step, to its run and the log of its job, and to the
  nodes that it was made from.
- **The runs** are four tabs: the plan of the next run, one run with its jobs, the
  log of a job, and the history. A run keeps the workflow that it used: the page says
  what changed since, and "Restore this workflow" brings it back.
- What you select is in the address of the page: a reload, a link and the back button
  keep the step, the node, the run and the job.

The app keeps its database and its work folders in `~/.fractal-v3-lite`
(`FRACTAL_LITE_HOME`). It starts the harness, the system tasks and the tasks from the
`bin` of the environment `tasks` (`FRACTAL_LITE_TASKS_BIN`). For the UI in development:
`pixi run -e app dev-ui`, beside `serve`.

A task package can have its own environment. The application installs none: each one
exists before it starts, and a map says where. `FRACTAL_LITE_TASK_ENVS` is a JSON
object from the name of a package to the folder `bin` of its environment. With no
variable, and with no `FRACTAL_LITE_TASKS_BIN`, each pixi environment beside `tasks`
that holds a command with its own name is the environment of the package of that
name: `cellvoyager-converter` and `basic-analysis-tasks` here. A job runs the harness
of the environment `tasks`, with the `bin` of its package first on the path.

```
pixi install -e cellvoyager-converter -e basic-analysis-tasks
```

The page "Tasks" is for every project. It lists the registered packages, with the
environment of each one and whether its commands are there, and the projects that use
it. A package that an environment holds and that is not registered is under "Found
here, not registered", with a button that registers it: after the install above, the
two packages are there. "Read the environments again" finds an environment that was
installed while the application runs. A package shows each task: what it does, what it
takes, what it creates, and its parameters with their defaults. "Unregister" removes
the manifest from the application, and leaves the environment and the data. The same
through the API:

```
curl -X POST -H "X-Fractal-Token: $(cat ~/.fractal-v3-lite/token)" \
     -H 'content-type: application/json' -d '{"command": "cellvoyager-converter"}' \
     http://127.0.0.1:8765/api/packages     # and the same for basic-analysis-tasks
```

The record of a plate, a well, an image or a label has two buttons to look at it.
"Open in vizarr" opens a small window of the browser with the image and its
channels, the objects of a label over its image, or the wells of a plate, with pan
and zoom. The viewer is vizarr, the npm package `@biongff/vizarr`: it comes with
the build of the UI, and loads in that window only. It reads the pixels from a
read-only server of the files of the dataset, which the application starts on
this machine and which ends when nothing reads from it. "Open in napari"
starts napari on the folder of the node: `pixi install -e viewer` one time, and the
application starts it from that environment (`FRACTAL_LITE_VIEWER_BIN`). A ROI table of an
image has "Open in vizarr" too: its image, with a box for each region, and their list.
See `docs/viewer.md`.

A plate, a well or an image with feature tables has "Explore tables": the explorer of
feature tables, under `/explorer/` of the app, with filters, a scatter, a histogram, a
heatmap of the plate and the conditions of the wells. A click on a point opens its
object in vizarr. Build it one time, beside the UI:

```
pixi run -e explorer explorer-build
```

See `docs/explorer.md`.

The workflow of a real plate has one scan, `convert_cellvoyager_init` with the folder
of a CellVoyager acquisition (the one with `MeasurementData.mlf`) and the name of the
plate, and three steps: `convert_cellvoyager_compute`, `threshold_segmentation` and
`measure_features`. `tests/test_real_plate.py` holds it.

The app is for one user on one machine, and it guards against the other pages of the
browser, not against the other programs of the user. A request must name this machine
as its host (`FRACTAL_LITE_HOSTS` adds names), and a request that changes something
holds a token of this start of the app. The page gets it by itself. A script reads it
in `~/.fractal-v3-lite/token` and sends it in the header `X-Fractal-Token`.

An agent such as Claude Code drives the same app through the same API, with the MCP
server `fractal` of `packages/fractal-mcp`. Claude Code started in this folder finds it
in `.mcp.json` (`/mcp` lists its tools), and the skill that says how to use it in
`.claude/skills/fractal-workflow/SKILL.md`. Start the app first; the server reads the
token in the file `token` of the home folder of the app, and again after each start of
the app. It sends `X-Fractal-Author: Claude` on each request, so the app keeps who
wrote the workflow and started a run, and the revision of the workflow on each write,
so it never writes over a change of the page. The tools: `describe_dataset`,
`list_tasks`, `describe_task`, `get_workflow`, `set_workflow`, `preview`, `run` and
`run_status`. `FRACTAL_MCP_URL` (`http://127.0.0.1:8765`), `FRACTAL_LITE_HOME` and
`FRACTAL_MCP_AUTHOR` (`Claude`) change where and who.

```
pixi install -e mcp
```

A job outlives the app: when the app stops, its jobs go on, and the next start finds
them and ends the run when they have ended. A task has no time limit unless the
variable `FRACTAL_TASK_TIME_LIMIT` gives one, in seconds, where the tasks run.

```
pixi run -e app test      # hash, predictor, engine, runner, the application
pixi run -e tasks test    # hash, disk, harness, system tasks, task library, example tasks
pixi run -e dev test      # the boundary test, the story with real processes, the API,
                          # the restart and the property tests, the tools of the MCP server
pixi run -e dev lint
pixi run -e dev types     # pyright
pixi run -e dev crash     # the story with a kill at one point of seven where a process
                          # can stop, and one round with real processes and SIGKILL;
                          # add --every-crash-point for each point (CI: each night)
pixi run -e dev crash-100 # 100 rounds with real processes and SIGKILL (CI: each night, Linux)
pixi run -e basic-analysis-tasks test   # the segmentation and the measurement, on ngio
pixi run -e cellvoyager-converter test  # the converter
pixi run -e image-processing-tasks test # projection, registration, smoothing, QC
pixi run -e cellpose-tasks test         # Cellpose-SAM; a long install, never in CI
FRACTAL_REAL_DATA=<acquisition folder> pixi run -e dev real
                          # a real plate from raw files to a table of measurements,
                          # with one environment and with one for each task package;
                          # skipped with no variable, and so in CI
pixi run -e app ui-unit   # the pure modules of the UI, with node --test
pixi run -e app ui-test   # the UI tests: Playwright in the Google Chrome of the machine
FRACTAL_REAL_DATA=<acquisition folder> pixi run -e app ui-test-real
                          # the real plate through the page; never in CI
```

The repository holds no raw data. With `FRACTAL_REAL_DATA`, the tests of the converter
read the acquisition too. `tests/test_valid_ome_zarr.py`, in the suite of `dev`, opens
each node of the story of the example tasks with ngio.

The property tests use hypothesis with the same examples each time.
`HYPOTHESIS_PROFILE=search` looks for new ones.

A ledger that holds a line that is not a ledger line stops each system task with an
error that names the line. `fractal-system-task repair-ledger <dataset folder>`, in the
environment `tasks`, moves each such line to `fractal/ledger.rejected.jsonl` and keeps
the others; start a sync after it.

| environment | holds |
| --- | --- |
| `app` | the packages of the app. No harness, no system task, no task package. |
| `tasks` | the packages that run where the dataset is. No engine, no app. |
| `cellvoyager-converter` | the converter, the task library and what they need. No harness. |
| `basic-analysis-tasks` | the analysis tasks, the task library and what they need. No harness. |
| `image-processing-tasks` | the image processing tasks, the task library and what they need. No harness. |
| `cellpose-tasks` | the Cellpose task, torch, the task library. No harness. |
| `mcp` | the MCP server, `httpx` and `mcp`. Nothing of the app: it speaks HTTP. |
| `dev` | everything, with ruff and pyright. |

## Milestones

- [x] M0 the workspace, the package skeletons, the boundary test
- [x] M1 `fractal-hash`, `fractal-predictor`
- [x] M2 `fractal-disk`, `fractal-harness`, `fractal-system-tasks` (0.5)
- [x] M3 `fractal-engine`: selection, plan, preview, selection counts, temporary steps
- [x] M4 the loop, `fractal-runner-local`, the store and the requests of the app
- [x] M5 `fractal-task-lib`, `example-tasks`
- [x] M6 the HTTP API
- [x] M7 the UI
- [x] M8 a real plate: `cellvoyager-converter`, `basic-analysis-tasks`, one environment for each
- [x] M9 an app for every day: projects, the workspace, the live run, the editor of a workflow, the task packages, vizarr and napari
- [x] M10 the explorer of feature tables, in the app under `/explorer/`, and the regions of a ROI table in vizarr
- [ ] M11 a person who did not write the app runs the real plate from this README alone

## What is not here

- OME-Zarr 1.x, foreign nodes and the import (phase 4, items 1 and 2).
- A runner for another place, such as Slurm, and a runner that installs a task
  package: the environment of each package is installed before, with pixi. The page
  "Tasks" says how, and installs nothing. Phase 4, items 3 and 6, plan the two as one
  track.
- Progress of a task, and resources that the runner reads.
- The comparison of the workflows of two runs, and the removal of the work folders
  of old runs: the list of the runs is in pages, and the work folders stay.
- A viewer of our own, and one that shows three dimensions: the window of the page is
  vizarr as its npm package gives it, with the regions of a ROI table over it; the
  explorer shows the tables, and napari does the rest.
- An Electron shell, or an installer.
- A `has_derived` condition is edited as JSON only. The other conditions, nested in
  `all of`, `any of` and `not`, the filters and the sources have editors of their own.

`docs/spec-notes.md` holds the points of the specification that this implementation had to
settle.
`docs/spec-feedback.md` holds the issues that this implementation proposes for the
specification, `docs/bugs.md` the known bugs, and `docs/roadmap.md` the plan.
`docs/engine-performance.md` holds the measures of the speed of the engine and the ways
to make it faster.
