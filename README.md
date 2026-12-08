# fractal-v3-app-lite

A prototype of a local Fractal app on the
[Fractal v3 specification](https://github.com/fractal-analytics-platform/fractal-v3-spec),
tag `v0.1.0a2`. The specification gives the documents and the shapes (`fractal-spec`); this
repository implements the components, one package for each, and an app on top.

Status: a prototype. OME-Zarr 0.5 only. Phase 0 and phase 1 of `docs/roadmap.md` are
done: the known ways to lose data are closed, and tests kill the app and the disk side
at each write. See "Milestones" and "What is not here".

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
| `example-tasks` | a task package | `fractal-task-lib` | done |
| `fractal-app-lite` | the part of the server, HTTP API, UI | `fractal-engine`, `fractal-predictor`, `fractal-runner-local` | done |

Two sides never import each other, and `tests/test_boundaries.py` checks it:

- **the app** (`fractal-engine`, `fractal-runner-local`, `fractal-app-lite`) opens no file of
  a dataset,
- **where the dataset is** (`fractal-disk`, `fractal-harness`, `fractal-system-tasks`,
  `fractal-task-lib`, `example-tasks`) knows no engine and no database.

The runner starts the harness and the system tasks as commands, and imports neither.

## Run

```
pixi run -e app build-ui  # build the UI one time (SvelteKit, static files)
pixi run -e app serve     # the API and the UI on http://127.0.0.1:8765
```

In the page, "Create the demo dataset" writes synthetic raw data, registers the example
task package and writes a workflow with four steps. Then: Scan, Run, change a parameter
and read the gate in the tab Runs.

The app keeps its database and its work folders in `~/.fractal-v3-lite`
(`FRACTAL_LITE_HOME`). It starts the harness, the system tasks and the tasks from the
`bin` of the environment `tasks` (`FRACTAL_LITE_TASKS_BIN`). For the UI in development:
`pixi run -e app dev-ui`, beside `serve`.

The app is for one user on one machine, and it guards against the other pages of the
browser, not against the other programs of the user. A request must name this machine
as its host (`FRACTAL_LITE_HOSTS` adds names), and a request that changes something
holds a token of this start of the app. The page gets it by itself. A script reads it
in `~/.fractal-v3-lite/token` and sends it in the header `X-Fractal-Token`.

A job outlives the app: when the app stops, its jobs go on, and the next start finds
them and ends the run when they have ended. A task has no time limit unless the
variable `FRACTAL_TASK_TIME_LIMIT` gives one, in seconds, where the tasks run.

```
pixi run -e app test      # hash, predictor, engine, runner, the application
pixi run -e tasks test    # hash, disk, harness, system tasks, task library, example tasks
pixi run -e dev test      # the boundary test, the story with real processes, the API,
                          # the restart and the property tests
pixi run -e dev lint
pixi run -e dev types     # pyright
pixi run -e dev crash     # the story with a kill at one point of seven where a process
                          # can stop, and one round with real processes and SIGKILL;
                          # add --every-crash-point for each point (CI: each night)
pixi run -e dev crash-100 # 100 rounds with real processes and SIGKILL (CI: each night, Linux)
```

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

## What is not here

- OME-Zarr 1.x, foreign nodes and the import.
- An apply while other jobs run: the loop waits for every job of a plan before the
  apply.
- A runner for another place, and one environment for each task package: every package
  runs in the environment `tasks`.
- An Electron shell.
- The UI edits the conditions `exists`, `=` and `in`, with `not`. Other conditions, the
  filters and the sources are edited as JSON.

`docs/spec-notes.md` holds the points of the specification that this implementation had to
settle.
`docs/spec-feedback.md` holds the issues that this implementation proposes for the
specification, `docs/bugs.md` the known bugs, and `docs/roadmap.md` the plan.
`docs/engine-performance.md` holds the measures of the speed of the engine and the ways
to make it faster.
