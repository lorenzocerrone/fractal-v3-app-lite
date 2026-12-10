# More real tasks: a plan

Written 2026-12-10, after the explorer v2 (PR #7).

## Start here

**The goal.** More real tasks for the app, in the shapes of input and output that no
task has run yet. Mostly to test the engine and the specification on real data; second,
to give the explorers richer tables. Today four real tasks exist: the CellVoyager
conversion (`packages/cellvoyager-converter`), and the threshold segmentation, the
measurement and the plate table (`packages/basic-analysis-tasks`).

**Decided with the user (2026-12-10):**
- The tasks are the ones of `fractal-tasks-core` (projection, registration), a Gaussian
  smoothing, the ideas 3, 4 and 5 below (mainly as tests of the engine), and
  Cellpose-SAM (good segmentation for little effort).
- **Rewritten in a minimal form**, not wrapped: no dependency on `fractal-tasks-core`,
  much less handling of edge cases, and basic parameters only. The reference for what
  each task computes is `fractal-tasks-core` at `main` (`e747767`, 2026-12-02), on ngio
  `>=1.1,<1.2`, as here.

**Ask the user before deciding:**
- Cellpose-SAM: which package (`cellpose>=4` directly, or a Fractal task package as the
  reference), and the download of the model (about 1 GB) and of torch. Before phase 4.

## The data (read only; copy, never write into)

- `/Users/locerr/data/fractal-demos/cardiac_diff_subset`: two CellVoyager cycles of one
  plate, `cycle1` and `cycle9`, 3.2 GB each. Wells B03 and B05, 8 fields, 42 z-planes,
  3 channels. The data of the projection and of the registration.
- `/Users/locerr/data/ConvertersTestData/Yokogawa-CellVoyager/raw/`: nine small
  acquisitions (51–566 MB), for quick runs.

## The phases

### 1. The projection (MIP)

Two tasks, the pattern of the converter and of the init and compute of
`fractal-tasks-core`, in a new package `packages/image-processing-tasks`:
- `project_init`: primary the plate, secondary the dataset (writable) and the images to
  project (many). Writes the plate `<output_plate_name>.zarr` (exact), its wells (maybe)
  and one unit for each image (maybe): a value with the path of the source image.
- `project_compute`: primary a unit, secondary the well of the unit (`parent_of`).
  Writes the projected image: one z-plane, at each level of the source, by a maximum
  (or mean, min, sum: one parameter `method`). The tables of the source are not copied.

What it tests: a step, not a scan, with `maybe` outputs (little tested, see
`docs/roadmap.md`); a second plate in one dataset, made from the first; the tables of
the segmentation and the plate table on the projected plate.

Done: unit tests of the two tasks on a small image; the workflow convert, project,
segment, measure, plate table on `cycle1` in a real app; a change of `method` in a
second run does the projection and everything after it again, and nothing before.

#### 1, as built

- The package `packages/image-processing-tasks`, its environment
  `image-processing-tasks` in `pixi.toml` (a copy of the one of `basic-analysis-tasks`),
  `pixi run -e image-processing-tasks test`.
- `project_compute` reads the source lazily (dask): a well of the cardiac plate is about
  4 GB as one array.
- **The root of the dataset has no role.** Its record is `type: collection`,
  `role: null`; the task library and the disk call it `dataset` inside. A task that
  writes at the root takes it as a secondary input with `accepts: {type: collection}`
  and `default: {parent_of: plate}`. With `role: dataset`, the engine refuses the job
  ("dataset accepts the role dataset, not None").
- **A step waits only for what its inputs name.** The first `project_init` took only the
  plate of the scan: it ran at once, before any image was converted, and wrote an empty
  plate. The engine was right; the task was wrong. `project_init` now takes the images
  as a secondary input (`many`), that the step binds to the images of the conversion
  (`related`, `descendant_of`); the preview shows the step waiting. The same holds for
  every task that reads the content of a node and not only the node: the content must be
  an input. A task of `fractal-tasks-core` that lists the images of the plate (as
  `init_projection_hcs`) has this problem in v3 unless its images are an input.
- **The cardiac subset does not match its metadata.** `cardiac_diff_subset` keeps 4 of
  the 8 fields of each well; in B05 the records say timeline `L03` and the files are
  named `L01`, so the conversion of B05 fails ("No such file"). A view in the scratchpad
  (links, and a `MeasurementData.mlf` with only the records that have a file, each B05
  record linked to its `L01` file) converts. The subset also holds
  `settings_files/illum_corr_images` and `registration_params`: for the illumination
  correction and the registration.
- A run that ends with a failed job is `incomplete`, a final state.
- **Done, on the cardiac `cycle1` in a real app** (project `cardiac`): convert, project,
  segment, measure, plate table, complete in 51 s. B03 (3, 19, 4320, 5120) and B05
  (3, 42, 4320, 5120) to (3, 1, 4320, 5120), 3 levels; the plate table of
  `cycle1_mip.zarr` has 3,306 nuclei (607 and 2,699). A change of `method` to `mean`:
  the preview keeps the conversion and `project_init`, has 2 jobs of `project`, the
  steps after it waiting, and 7 nodes to overwrite; the run did that (`deleted: 7`, 15 s),
  float32 images, 3,639 nuclei. Back to `mip` after.
- Tests: `image-processing-tasks` 8; `basic-analysis-tasks` 25 and `tasks` 191, as before.

### 2. The registration (multiplexing)

Both cycles converted into one plate as two acquisitions (two scans, the
`acquisition_id` of the converter), then:
- `calculate_registration`: primary an image of a cycle that is not the reference,
  secondary its image in the reference cycle (same well, same field). The shift by
  phase correlation, on one channel, at one level; written as a ROI table of the image.
- `registration_consensus`: primary the well, secondary the ROI tables of its images.
  The region that every cycle covers, as a ROI table of each image. One job per well:
  the level between image and plate (idea 4).
- `apply_registration`: primary an image, writes the registered image (a new image).

What it tests: two scans writing one plate; a secondary input that pairs nodes across
acquisitions; one job per well over many images.

### 3. Small tasks for the engine

- `gaussian_smoothing`: an image to a new image, with `sigma`. A chain of derived
  images: what a change of `sigma` invalidates after it.
- A quality control: a score of focus and a fraction of saturated pixels for each
  image, in a table, with a flag `qc_pass`. The steps after it take only the images
  that pass: an open question of the specification (a filter in the selection, or a
  task that marks nodes), to bring to the user before code.
- A classification: a rule on features (a column, a threshold) that adds the column
  `class`: a new table, or a change of `nuclei_features`? Also to bring to the user.

### 4. Cellpose-SAM

A package of its own with its own environment (torch). On this Mac, CPU or MPS: at a
lower level of the image. What it tests: the environment of one package for real, a
long job, its cancel and a time limit (runner issues R1 and R4 in `docs/roadmap.md`).

## How to work

Commit on this branch only (`claude/real-tasks`); no push and no pull request unless the
user asks. Before the code of each phase, a short plan to the user.
