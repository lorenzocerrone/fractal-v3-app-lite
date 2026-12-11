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

**Checked before the plan (2026-12-10, a project `probe` with no conversion):** two scans
of the converter, `cycle1` with `acquisition_id` 0 and `cycle9` with 1, both with
`plate_name: cardiac`, write one plate: two wells, each with the units `0` and `1`, and
the preview plans 4 conversions. Each converted image has `values.acquisition`, and
the apply writes the acquisition in the well and in the plate. The converter writes
`FOV_ROI_table` (4 fields here) and `well_ROI_table` in each image; the channels are
`A01_C01` (DAPI), `A01_C02`, `A02_C03`.

**On the projections**, as the Fractal multiplexing demo: 2D, fast, and the shift of a
field in z is not needed for a MIP. So two changes to phase 1 first:
- `project_compute` writes the acquisition of its source in the new image
  (`values.acquisition`, from the unit), and copies the ROI tables of the source, with
  one z plane. Without them the registration has no fields to loop over.
- `project_init` and `project_compute` are unchanged otherwise; the step of
  `project_init` takes the images of both acquisitions.

**The tasks**, in `image-processing-tasks`; minimal forms of the three tasks of
`fractal-tasks-core`:
- `calculate_registration(image, reference, channel, level)`: for each field of
  `FOV_ROI_table`, the shift of `image` against `reference` by phase correlation
  (`skimage.registration.phase_cross_correlation`), on one channel, at one level,
  after a rescale of the intensities to the quantiles 0 and 0.99. Writes a new table
  of the image, `registration`: one row for each field, `translation_y`,
  `translation_x` in micrometres. The step: primary the projected images with
  `values.acquisition` not 0; secondary `reference` by `sibling_of` the projected
  images with `values.acquisition` 0: the image of the reference cycle in the same well.
- `registration_consensus(well, tables)`: for each field, the region that every cycle
  covers: the largest shift in each direction over the cycles (0 for the reference).
  Writes one table of the well, `registration_consensus`: for each field and each
  acquisition, the box to read. One job for each well (idea 4). The step: primary the
  wells, secondary the tables of `calculate_registration` under the well
  (`descendant_of`).
- `apply_registration(image, well, consensus)`: reads the box of each field for the
  acquisition of the image and writes a new image `<name>_registered` in the well,
  each field cropped to the consensus, all images with one shape. Also the reference
  cycle. The step: secondary `consensus` by `sibling_of` the table of the consensus
  (a table of the well is a sibling of the images).

**Then, to use it:** segment the registered image of cycle 1 (DAPI), and measure the
registered image of cycle 9 in those nuclei: the label of another image, by two
relations (`sibling_of` the registered image of acquisition 0, then `descendant_of`
the label of the segmentation). A plate table with the intensities of both cycles.

**What it tests:** two scans writing one plate; a pairing of nodes across acquisitions
by `sibling_of` and `where`; one job for each well over the tables of its images; a
table of a well; a relation of two steps; and what a new run redoes when one cycle is
converted again (only that cycle's shift, then the consensus and every apply of the well).

**Done:** unit tests of the three tasks on a synthetic pair with a known shift (the
shift found within one pixel at the level used; the consensus and the crop exact);
the workflow on both cycles in a real app; the measured `cycle9` intensities in the
plate table; one change (the `channel` of the registration) redoes the shift, the
consensus and the apply, and not the conversion or the projection.

**Not in this phase:** 3D registration, `chi2_shift`, labels registered with their
image, an image overwritten in place (a task creates nodes only).

#### 2, as built

- In `image-processing-tasks`: `calculate_registration`, `registration_consensus`,
  `apply_registration`; `project_compute` now keeps the acquisition of its source and
  its ROI tables with one z plane. 14 tests (6 of the registration, on a synthetic pair
  with a known shift for each field: the shift within one pixel at levels 0 and 1, the
  consensus exact, the two registered images equal inside it and 0 outside).
- The consensus holds only offsets from the start and the end of each field (from the
  shifts, the reference counting as 0): so it needs no acquisition and no geometry, and
  each `apply_registration` reads its own fields and its own shift (an optional input:
  none for the reference). The acquisition of a new image comes from the list of its
  well (an input of the task), as a task gets no free value of a node.
- **On the cardiac plate in a real app** (project `multiplex`; both cycles, 10 steps):
  complete in 75 s. Shifts of cycle 9 about (-3.3, -8.6) um in B03 and (-5.2, -9.7) um
  in B05, the same in the 4 fields of each well. The DAPI correlation of the two cycles
  from 0.46 to 0.98 (B03) and from 0.08 to 0.96 (B05), inside a consensus of 96-97 % of
  the pixels. Cycle 9 measured in the nuclei of cycle 1 (a label of another image, by
  `sibling_of` then `descendant_of`): the plate table has as many rows for each cycle
  (616 and 2,451).
- A change of the level of the registration (1 to 2; not its channel: the other
  channels are other stains in the two cycles): the run kept the conversion and the
  projection and redid the shift (2), the consensus (2), the apply (4), the
  segmentation, the measurements and the plate table, 23 nodes replaced, 24 s. The
  preview gave the jobs of the steps with a `where` on `values.acquisition` wrong (0, 0
  and 4 for 2, 2 and 2): `docs/bugs.md`, E10. The run was right.
- The plate table joins the cycles by rows (`path_in_well` `0_registered`,
  `1_registered`, the same labels), not by columns: a join of the two cycles into one
  row for each nucleus is a task to come.

### 3. Small tasks for the engine

**The two open questions, answered by the specification (2026-12-10):**
- **QC that steers the steps after it.** A task creates nodes only, so it cannot mark an
  image. The selection language has what is needed: `has_derived` holds for a node
  when a job created, from it, a node that a step gives and that a condition holds for;
  and a workflow can name a filter (`{"filter": "passes_qc"}`) that several steps use.
  The QC task writes a table `qc` in each image with the free value `qc_pass`; a step
  takes the images `where {"filter": "passes_qc"}`. The engine waits for the QC step to
  close before it decides (E1).
- **A classification that adds a column.** A task cannot change `nuclei_features`. It
  writes a new feature table, `nuclei_classified`: the features and a column `class`.
  The plate table is then made from the classified tables. A change of the rule redoes
  the classification and the plate table, not the measurement.

**The tasks:**
- `gaussian_smoothing(image, well, sigma)` in `image-processing-tasks`: a new image
  `<name>_smooth` in the well, each channel smoothed in y and x with `sigma` in
  micrometres; the acquisition and the ROI tables of the source.
- `quality_control(image, channel, min_focus, max_saturated)` in
  `image-processing-tasks`: on one channel, the focus (the variance of the Laplacian,
  at the first level) and the fraction of pixels at the largest value of the type.
  A table `qc` of the image, one row; its free values `qc_pass`, `focus`, `saturated`.
- `classify(image, table, column, threshold, table_name)` in `basic-analysis-tasks`:
  `class` is `high` when `column` is above `threshold`, else `low`.

**The workflow, a new project on the cardiac `cycle1`:** convert, project, smooth, QC on
the smoothed images, segment only the images that pass (the filter), measure, classify
(by the mean DAPI intensity), plate table.

**Done:** unit tests of the three tasks; the workflow in a real app with thresholds that
fail one of the two images (on purpose: the image that fails gets no label and no row);
three changes, each with what the next run redoes, preview against run:
- `sigma`: the smoothing and everything after it; not the conversion and the projection.
- `min_focus`, so that both images pass: the QC, then the segmentation of the image
  that now passes (and what follows); the image that passed already keeps its label?
  To see: the QC table of both images is new, so the engine may redo both.
- the `threshold` of the classification: the classification and the plate table only.

#### 3, as built

- `gaussian_smoothing` and `quality_control` in `image-processing-tasks` (20 tests
  there), `classify` in `basic-analysis-tasks` (29). The focus of the QC is the variance
  of the Laplacian of the intensities divided by their 99th percentile: divided by the
  largest value of the type, as first written, the cardiac images gave 4e-10, and a
  limit depended on how bright an image is. It is still small on this data (1e-5: the
  pixels of the projection are 0.16 um).
- **On the cardiac `cycle1` in a real app** (project `qc`; 9 steps, 69 s), with
  `sigma` 1 and `min_focus` 9e-6: B03 (focus 7.2e-6) fails, B05 (1.1e-5) passes. Only
  B05 is segmented, measured and classified; B03 has its QC table and nothing else; the
  plate table holds B05 only, 1,293 nuclei.
- **What each change redid:**

  | change | the run | the preview |
  | --- | --- | --- |
  | `sigma` 1 to 0.5 (B03 passes now: focus 1.8e-5) | smoothing, QC, then segment, measure, classify of both images, plate table; 12 nodes replaced | right on the replaced nodes; 0 jobs waiting behind the filter where the run did 2 (E10) |
  | `min_focus` 9e-6 to 2e-5 (B03 fails again) | QC; the label and the two tables of B03 removed; B05 keeps its segmentation, measurement and classification; plate table; 6 nodes deleted | right: `maybe_overwrite` 7, the steps waiting |
  | `min_focus` back to 9e-6 | QC; B03 segmented, measured, classified again; B05 kept; plate table | right: 1 job waiting in each step |
  | `threshold` of `classify` 290 to 400 | the classification of both images and the plate table; 3 nodes replaced | right |

- So a filter on a derived node does what an image that changes its verdict needs: the
  results of an image that fails are removed, those of an image that passes both times
  are kept (the QC table is not an input of the steps behind the filter, only of the
  filter).

### 4. Cellpose-SAM

Decided with the user (2026-12-10): `cellpose>=4` directly (Cellpose-SAM), in a minimal
task; the download of torch and of the model is fine.

#### 4, as built

- The package `packages/cellpose-tasks`, its environment `cellpose-tasks` (Python 3.12,
  `cellpose` 4.2.1, `torch` 2.11, the GPU of a Mac by MPS). One task,
  `cellpose_segmentation(label_name, channel, second_channel, level, diameter,
  flow_threshold, cellprob_threshold)`: 2D, at one level; the label has the size of
  that level. The default model of Cellpose 4.2 is `cpsam_v2` (not `cpsam`), in
  `~/.cellpose/models` (1.2 GB; it was on this machine already).
- **The install took 12.7 minutes**: `opencv-python-headless` 5.1 has no wheel here and
  was built from source. With that and the model, this environment is not in CI.
- 5 tests: 4 with a stand-in model (the channels, the level, the shape of the label, a
  warning when nothing is found), and one with Cellpose-SAM itself, when its weights are
  on the machine (3 s; it finds three discs).
- **On the cardiac projection** (project `cardiac`, three steps added: Cellpose, a
  measurement, a plate table): the preview planned only the new steps. One of the two
  jobs failed inside Cellpose (`masks_to_flows_gpu`: an index out of bounds on MPS, in
  the check of the flows). Alone, and two at once, the same image then segmented with
  no error (61 s; 115 s each): an intermittent fault of Cellpose or torch on MPS, not of
  the task. A new run redid only that job and what waited on it.
- Cellpose-SAM against the threshold segmentation, on the same images: B03 2,107
  nuclei (median 107 um2) against 607 (95 um2); B05 3,091 (81 um2) against 2,699
  (50 um2). The threshold merges nuclei that touch.
- **A stop during two jobs of 2 minutes or more** (Cellpose at level 0): the run is
  `stopped` 1 s after the request, both jobs `cancelled`, no Cellpose process left (R1,
  R4 hold). But the results of the last run were gone: a run deletes a node that it
  will overwrite before the job that writes it again, so after a stop the dataset has
  neither the old label nor the new one (5 nodes here). That is the design of the run,
  to state to a user: a stop is not an undo.

## How to work

Commit on this branch only (`claude/real-tasks`); no push and no pull request unless the
user asks. Before the code of each phase, a short plan to the user.
