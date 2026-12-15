# The explorer of plain OME-Zarr (and Fractal v2 data): a plan

Written 2026-12-10, at the end of the session that built the v3 explorer
(`packages/fractal-explorer`, PR #4). For the session that starts this work.

## Start here

**Read first:** this page; `packages/fractal-explorer/README.md` (what the explorer is,
how to run and test it); `docs/explorer.md`, the sections "Start here", "The
versions", and the "as built" sections (what was found while building, with reasons).

**The goal.** An explorer of the tables of **plain OME-Zarr** (0.4 in Zarr format 2,
and 0.5), with ngio tables and none of Fractal's own additions (no Fractal block on a
node, no `fractal_dataset.json` at the root). Fractal v2 data is the first case, but
the scope is any OME-Zarr with ngio tables (said by the user, 2026-12-10). It has what
the v3 explorer has: the tables of a plate, filters with counts, scatter, histogram,
plate heatmap, export, share links, a click from a point to its object in vizarr. It
is a second app, not a mode of the first.

**Decided with the user (2026-12-10):**
- A second explorer is built, for plain OME-Zarr. This replaces the line of
  `docs/explorer.md` "the old explorer stays as it is for Fractal v2".
- The v3 explorer stays Fractal v3 only, and does not change for the second app's sake
  beyond the moves of phase A.
- A shared core and two thin apps, in this repository, as sibling packages. Why: about
  80% of the code is the same (engine, table readers, plots, the explore page, the
  viewer); what differs is the catalogue (how a dataset lists its nodes) and how the
  data is reached. A fork would need every fix made twice. Published to npm only if
  the second app later needs a repository of its own.
- The names: `packages/explorer-core`, `packages/fractal-explorer` (v3, keeps its
  name: no change to the app, pixi or CI), `packages/ome-zarr-table-explorer`. "Table"
  rather than "features": the page opens ROI and condition tables too.
- A dataset is reached by a URL of a plate or an image on an HTTP server with range
  requests and CORS (`#source=<URL>`). Through Fractal server: perhaps later, not
  planned.
- Conditions: the tables of type `condition_table` of the ngio specification, with
  any backend (not only the CSV of the CellVoyager converter).
- The real dataset: `/Users/locerr/data/fractal-demos/20200812-CardiomyocyteDifferentiation14-Cycle1_mip.zarr`,
  read only (39 GB; a small copy may be made: the metadata, the tables, the coarsest
  levels). OME-Zarr 0.4, a plate of rows B–G and columns 03–11; each image has
  `FOV_ROI_table`, `well_ROI_table`, `nuclei_ROI_table`,
  `nuclei_measurements_scmultiplex`, `nuclei_measurements_apx`.

**Ask the user before deciding:** nothing open now.

**Rules of work** (as for the v3 explorer):
- Before writing code, give the user a short plan of the phase.
- A branch of its own (`claude/explorer-v2` holds this page); commit on it only. No push
  and no pull request unless the user asks.
- Do not reopen what is decided without asking.

## Where the v3 explorer is (main, 2026-12-10)

`packages/fractal-explorer`, about 4,400 lines of JavaScript and JSX, React 18.3 (as
`@biongff/vizarr` 1.5.0 asks), Vite, Plotly (custom bundle), hyparquet, zarrita 0.7.

| task (`pixi run -e explorer …`) | what | count |
| --- | --- | --- |
| `explorer-unit` | the pure modules, `node --test src/lib/` | 63 |
| `explorer-test` | Chrome on the spike fixture (10^6-row plate table, viewer, tree) | 19 |
| `explorer-test-demo` | the demo dataset of the app | 3 |
| `explorer-test-tasks` | a plate of the real tasks; the explorer in a real app | 6 |
| `explorer-test-real` | local only, `FRACTAL_REAL_DATA` | 2 |

Practical notes:
- Ports: the browser tests use 4317 (page) and 8417 (data). If something of the user
  runs there, set `EXPLORER_PAGE_PORT` and `EXPLORER_DATA_PORT` (4327 and 8427 worked).
  An app of a test is on a free port (`tests/app.js`, `withApp`): never a fixed one, as
  a fixed port once reached another session's app.
- `gh` fails with the git of the system ("unknown repository extensions found:
  objectformat"): `export PATH="$HOME/.pixi/envs/git/bin:$PATH"` and pass
  `-R lorenzocerrone/fractal-v3-app-lite`.
- After a build, a page that was open asks for a worker file that is gone: reload.

## What v2 data is (verify on a real dataset)

From the formats, not yet checked on real v2 data: check each point first.

- OME-Zarr 0.4 in Zarr format 2: `.zgroup`, `.zattrs`, `.zarray`; the metadata at the
  top of `.zattrs` (`plate`, `well`, `multiscales`, `labels`), not under `ome`.
- No `fractal_dataset.json` and no Fractal block (`attributes.fractal`): no task,
  parameters, run or hash of a node.
- Tables: `<node>/tables/.zattrs` with `{"tables": [...]}`; each table group with
  `type`, `fractal_table_version` (rather than `backend` / `table_version`), `region`,
  `instance_key`. AnnData in Zarr format 2 for most; ngio's later backends (Parquet,
  CSV) may appear. Older tables may have no `type`.
- vizarr reads 0.4 already.

## What in the v3 explorer assumes v3 (from the code on main)

- `src/lib/catalogue/v05.js`: reads `zarr.json` (`attributes.ome`), requires
  `fractal_dataset.json` at the root and a Fractal block on each node, else an error.
- `src/lib/tables/anndata.js`: `zarr.open.v3` for each array.
- `src/lib/catalogue/tables.js`: a table is ngio only with `backend` or
  `table_version`.
- `src/lib/catalogue/fresh.js`: "out of date" from the provenance hashes: v3 only.
- `src/components/Viewer.jsx`: reads `<image>/zarr.json` for the z scale.
- `src/lib/app.js`, and the `#app=` links: the v3 app only.

## The module map: core or v3

From the imports on main. Core: no knowledge of OME-Zarr versions, of the Fractal
block, or of the app.

| core (`explorer-core`) | v3 app (`fractal-explorer`) |
| --- | --- |
| `lib/engine/*` (worker, core, export, client) | `lib/catalogue/v05.js` |
| `lib/tables/*` (parquet, anndata, csv, columns, conditions, index) | `lib/catalogue/fresh.js` |
| `lib/plots/*` | `lib/app.js` |
| `lib/catalogue/http.js`, `limit.js`, `tables.js` | `App.jsx`, `main.jsx`, `OpenBar.jsx`, `Summary.jsx` |
| `lib/view.js`, `lib/fragment.js`, `lib/locate.js`, `lib/tree.js` | the Playwright suites and fixtures (they test the v3 app) |
| `lib/viewer/deck.js` | |
| `components/Explore.jsx`, `Plot.jsx`, `Viewer.jsx`, `Floating.jsx` | |
| `components/TableCatalogue.jsx`, `DatasetTree.jsx` (after the changes below) | |

The couplings to cut, so that the core has none of the right column:
- `Explore.jsx` and `TableCatalogue.jsx` import `fresh.js` (the "out of date" badge):
  the freshness goes in the table record the catalogue gives (it already sets
  `table.fresh`), and the core shows it when present.
- `TableCatalogue.jsx` imports `app.js` (the vizarr window of the app): the ROI link
  becomes a prop (`roiLink(table)`), given by each app.
- `Viewer.jsx` reads `zarr.json`: it takes the image's axes and scale from the
  catalogue (`ImageRecord`), or tries `zarr.json` then `.zattrs`.
- `DatasetTree.jsx` reads `<node>/zarr.json` itself for the Fractal block of a label,
  and says "Built from fractal_dataset.json" (found 2026-12-10, not in the list
  above): the block comes from the catalogue (a reader the app gives), and the text
  from the app.
- `fragment.js` knows `app=`: harmless in the core (v2 never sets it); leave it.
- The catalogue interface, written down in the core: `openCatalogue({ source, node,
  fetch, signal })` answers `{ source, node, dataset, plates, wells, images, tables,
  reads, capabilities }`, the shapes of `v05.js` today (`NodeRecord`, `PlateRecord`,
  `WellRecord`, `ImageRecord`, `TableRecord`). `capabilities`: `{ provenance,
  freshness }`, so the core hides the task column, the "out of date" badge and the
  tree's task record when the data has none. The fields that need a block (`fractal`,
  `task`) are null or empty in v2.

How the apps get the core: a `file:../explorer-core` dependency (no workspace
tooling), or npm workspaces. Check first that Vite and `@vitejs/plugin-react` compile
the JSX of a linked package (outside `node_modules` once resolved, they should), and
that the worker (`new URL('./worker.js', import.meta.url)`) still bundles from it.

## Phases

### A. The core, with no change of behaviour

Move the left column into `packages/explorer-core`, cut the couplings above, and make
`fractal-explorer` import the core. Its unit tests move with the modules (pixi task
`explorer-core-unit`, or `explorer-unit` running both).

Done when: every suite of the table above passes unchanged, with the same counts; the
v3 build works under `/explorer/` of the app (`explorer-test-tasks`); CI green. No new
feature in this phase.

### A, as built (2026-12-10)

- **`packages/explorer-core`**: the left column of the module map, moved with `git mv`
  (the files are renames, most with no line changed). The v3 app imports it by path
  (`explorer-core/components/Explore.jsx`) through a dependency
  `"explorer-core": "file:../explorer-core"`, a link in its `node_modules`. No npm
  workspaces.
- **The core has no `node_modules`**: its npm packages are peer dependencies, the
  app's. A core module resolves them from its own folder, where they are not, so the
  app's `vite.config.js` lists them in `resolve.dedupe`, and `explorer-unit` runs
  `node --preserve-symlinks`. The build is the same as before: the same chunks, the
  same size, the worker bundled, React once (vizarr's Viewer chunk had its part of
  React before too). `explorer-dev` serves the core's files.
- **The couplings cut**: `freshnessText` and the `Freshness` type in the core
  (`lib/catalogue/freshness.js`; `fresh.js` re-exports it); the ROI link is a prop
  `roiViewer` (`{href, label, name, target}` or null) of `TableCatalogue` and
  `DatasetTree`, made by the app (`vizarrRoiViewer` in `app.js`, `roiViewerPage` of
  the core with `VITE_ROI_VIEWER_URL`); the Viewer reads the image's attributes with
  `readAttributes` (`zarr.json`, else `.zattrs`); the tree takes `readBlock` (the
  block of a label; `v05.js` reads it) and `about` (its line) from the app.
- **The catalogue interface** is written in `lib/catalogue/catalogue.js`; `v05.js`
  gives `capabilities: {provenance: true, freshness: true}`. The core reads none of it
  yet: phase B hides what a catalogue cannot say.
- **The tests that need a catalogue stay in the v3 app**: `tree.test.js`,
  `view.test.js` and `tables.test.js` read the v3 dump `testdata/spike.json`. The core
  has 33 unit tests of its own (`explorer-core-unit`); `explorer-unit` runs the 63.
- **Checked**: `explorer-unit` 63, `explorer-test` 19, `explorer-test-demo` 3,
  `explorer-test-tasks` 6 (the build under `/explorer/` of a real app), each with the
  same test names as before the move. `explorer-test-real` was not run (it needs a
  CellVoyager acquisition). CI is not checked: nothing is pushed.
- **Ports**: a run of the explorer tests from another checkout held 4317 and 8417;
  4327 and 8427 worked.

### B. `ome-zarr-table-explorer` on 0.4 and 0.5 fixtures

- `src/lib/catalogue/plain.js`: the same records from the OME-Zarr metadata, 0.4
  (`.zattrs`, at its top) or 0.5 (`zarr.json`, under `attributes.ome`); no block is no
  error. The root: a plate or an image opened by URL (`#source=<URL of plate.zarr>`).
- In the core: the AnnData reader opens Zarr format 2 too (`zarr.open` detects the
  format, or `open.v2`); zarrita reads its Blosc and Zstd chunks. `tables.js` accepts
  `fractal_table_version`. Conditions from any `condition_table`, whatever its backend.
  These help v3 too, so they are core changes with unit tests.
- The fixtures: `tests/fixtures/make_spike_fixture.py` of the v3 app, with no Fractal
  blocks and no `fractal_dataset.json`, in 0.4 (`ngff_version="0.4"`) and in 0.5, in
  the environment `explorer-fixtures` (ngio 1.1.6). The same boxes and tables, so the
  expected numbers of the v3 tests apply.
- The page: the catalogue, Explore, the viewer and the tree, with `capabilities`
  `{ provenance: false, freshness: false }`.

Done when: on both fixtures, the catalogue lists the plate, wells, images and tables;
the heatmap of a feature table equals what polars computes (as `tests/explore.spec.js`
does for v3); a click on a point opens its object with the box of its masking ROI
table; then once on the user's real dataset (above).

### B, as built (2026-12-10)

`packages/ome-zarr-table-explorer`: the core with a catalogue of plain OME-Zarr, an
address bar, a summary. Decided with the user: no plate table in their data is
acceptable (the image tables of one name are joined, one read each); a plate table for
the tests may be made with ngio.

- **The catalogue** (`src/lib/catalogue/plain.js`): the root says the Zarr format of the
  whole (`zarr.json`, else `.zattrs`), so a 0.4 plate costs one request more (its
  `zarr.json`, a 404) and no other. The OME metadata is under `ome` in 0.5, at the top
  of `.zattrs` in 0.4; the lists of a plate and a well are the same, and moved to the
  core (`lib/catalogue/ome.js`). Each table record carries `zarrFormat`. No block, no
  task: `capabilities: {provenance: false, freshness: false}`.
- **The address**: the URL of the OME-Zarr, split into `source` (the folder) and `node`
  (its name), so the paths of the core (`plate.zarr/A/01/0`) and its links stay as in
  v3. A plate, a well or an image opens.
- **In the core**: the AnnData reader opens Zarr v2 when the table says so (`zarr.open.v2`;
  zarrita 0.7 reads Blosc, LZ4 and `vlen-utf8`), and reads an empty array as empty
  (zarrita throws on one: a condition table has no feature). `fractal_table_version`
  makes a table an ngio table, in AnnData. Conditions are read from a
  `condition_table` in CSV, AnnData or Parquet (`tables/one.js`, `readRecords`). A
  feature table opens in the three formats too (`openOne`; a file in CSV is read
  whole, up to 50 MB). With no
  provenance, the list of tables has no "Written by" column and the tree no Fractal
  record. The tests of both apps share `explorer-core/testing/` (the data server,
  polars, the page helpers).
- **The core installs its own test dependencies** (zarrita, hyparquet, with
  `legacy-peer-deps`): a pure module of the core now reaches zarrita (the conditions
  read AnnData), and the core's own `node --test` must resolve it.
- **What Fractal v2 data is, checked on the user's plate** (the Fractal demos, 0.4):
  Zarr v2, the metadata at the top of `.zattrs`; tables with `fractal_table_version:
  "1"`, `encoding-type: anndata`, no `backend`; `X` float64 in Blosc LZ4, 236 features,
  chunks of 30 columns; `obs` with `_index: label` (text) and categorical columns; the
  regions of the feature tables are `../nuclei` in one and `../labels/nuclei` in the
  other (the core keeps the last name, so both are `nuclei`); the ROI tables have their
  own `_index` and a column `label`. ngio 1.1.6 reads them (`FeatureTableV1`).
- **The fixtures**: `tests/fixtures/make_plain_fixture.py`, the spike plate in 0.4 and in
  0.5 with no Fractal part, a plate table of 10^5 rows, its condition tables in AnnData
  (0.4) and Parquet (0.5); `tests/fixtures/copy_plate.py`, 4 wells of the user's plate,
  levels 3 and 4 of each image and label (their multiscales list only those), every
  table, and a plate table of `nuclei_measurements_apx` joined with ngio in Parquet
  (148,906 rows, 517 MB in all).
- **Checked**: `ome-explorer-unit` 6; `ome-explorer-test` 13 (2 fixtures, then for each
  of 0.4 and 0.5: the catalogue, the heatmap against polars with and with no filter,
  the conditions against polars and from the image tables, a click on a point with the
  box of its masking ROI table, the tree; and an error); `ome-explorer-test-real` 4 on
  the user's plate (the catalogue; the heatmap of the area against polars, from the
  plate table and from the 4 image tables; a click on the largest nucleus of B/03, its
  box as ngio reads it from `nuclei_ROI_table`). The v3 suites again, after the changes
  of the core: `explorer-unit` 68 (63, and 5 new of the core), `explorer-core-unit` 38,
  `explorer-test` 19, `explorer-test-demo` 3, `explorer-test-tasks` 6. CI not changed
  yet (phase D); nothing pushed.

### C. How the data is reached

Decided (2026-12-10): by URL (`#source=`, the address bar of the app); nothing more to
build now. With Fractal server: a module like `lib/app.js` (the only
one that knows the server's API), its sign-in, and how the files are served. Planned
with the user only if they ask for it.

### D. CI, docs

A CI job for `ome-zarr-table-explorer` (as the "Explorer" job of `.github/workflows/ci.yml`), its
README, and `docs/explorer.md` pointing here for plain OME-Zarr and Fractal v2.

### D, as built (2026-12-10)

- **CI**: the job "Explorer" runs `explorer-core-unit` on its own, then the v3 steps as
  before, then `ome-explorer-unit` and `ome-explorer-test` (the plain fixture, written
  by `explorer-fixtures`, which the job already installs); the traces of a failed test
  of either app are kept. `ome-explorer-test-real` stays local, as
  `explorer-test-real`.
- **Docs**: the READMEs of the three packages; `docs/explorer.md` ("What it is not",
  "The versions") and `docs/roadmap.md` point here.
