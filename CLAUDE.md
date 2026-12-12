# fractal-v3-app-lite

A proof of concept of Fractal v3: a local app (Python server, SvelteKit UI) that runs
image analysis workflows on an OME-Zarr dataset. The plans and the notes are in `docs/`.

## Tests

- `pixi run -e app test`: the app (hash, predictor, engine, runner, application).
- `pixi run -e app ui-unit`: the pure modules of the UI.
- `pixi run -e app ui-test`: the stories in the browser. It builds the UI first, and
  takes a free port, so two checkouts on one machine can run it at the same time.
- `pixi run -e tasks test` and `pixi run -e dev test`: the disk side, and the boundary.

## Large plans

A large piece of work has a plan in `docs/<name>-plan.md`, which the user approves,
with its mocks when it has some. It is then built this way:

- The plan has a branch of its own, named after its scope (`plan/centre-pane` for
  `docs/centre-pane-plan.md`). Nothing of the plan goes to `main` before the end.
- The plan is cut in steps that one session can build. Each step is a branch and a
  pull request **into the branch of the plan**. The plan says what each step needs and
  which files it owns, so that the steps that are ready at one time can be built at
  one time.
- Several sessions work at one time, each in its own clone. A session claims a step
  before it builds: it pushes the branch of the step, with the exact name of the plan,
  and opens a draft pull request. What is merged, claimed and ready is read from
  `origin`, never from a clone.
- `/build-step <name> <step>` builds a step from start to merge: the build, the tests,
  the pull request, a review by a fresh agent that posts its findings on the pull
  request, the fixes, and the merge into the branch of the plan. `next` takes the first
  step that is ready, `all` goes on step after step.
- For the steps of a plan, a session commits, pushes, opens pull requests into the
  branch of the plan and merges them there with no question to the user. The user does
  not review a step.
- A step builds the plan as the user approved it. A change that the user would see and
  that the plan or its mocks do not show is not a session's to make: the session stops
  and asks. Smaller choices go under "Deviations" in the pull request of the step.
- At the end, one pull request goes from the branch of the plan to `main`, with the
  list of the steps and of their deviations. The user reviews that one, and merges it.
  No session merges into `main`.

A small change that is not part of a plan does not need this.
