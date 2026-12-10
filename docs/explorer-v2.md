# The explorer for Fractal v2 data: a plan

Written 2026-12-10, at the end of the session that built the v3 explorer
(`packages/fractal-explorer`, PR #4). For the session that starts this work.

## Start here

**Read first:** this page; `packages/fractal-explorer/README.md` (what the explorer is,
how to run and test it); `docs/explorer.md`, the sections "Start here", "The
versions", and the "as built" sections (what was found while building, with reasons).

**The goal.** An explorer of the feature tables of Fractal v2 datasets (OME-Zarr 0.4,
Zarr format 2), with what the v3 explorer has: the tables of a plate, filters with
counts, scatter, histogram, plate heatmap, export, share links, a click from a point
to its object in vizarr. It is a second app, not a mode of the first.

**Decided with the user (2026-12-10):**
- A v2 explorer is built: `fractal-explorer-v2`. This replaces the line of
  `docs/explorer.md` "the old explorer stays as it is for Fractal v2".
- The v3 explorer stays v3 only, and does not change for v2's sake beyond the moves of
  phase A.

**Proposed, confirm with the user before phase A** (the user was "not sure" between
the two):
- A shared core and two thin apps, not a fully independent project. Why: about 80% of
  the code is the same (engine, table readers, plots, the explore page, the viewer);
  what differs is the catalogue (how a dataset lists its nodes) and how the data is
  reached. A fork would need every fix made twice. A fork only makes sense if v2 is a
  short transition with an end date and no new features.
- In this repository, as sibling packages: `packages/explorer-core`,
  `packages/fractal-explorer` (v3), `packages/fractal-explorer-v2`. Published to npm
  only if v2 later needs a repository of its own.

**Ask the user before deciding** (their answers shape phases B and C):
1. Shared core and two apps in this repository: yes? (above)
2. How a v2 user reaches a dataset. There is no `fractal_dataset.json` in v2 (the
   dataset is a record in Fractal server) and no data service: the data sits on a file
   share behind Fractal server. Options: a URL of a plate or an image on an HTTP server
   with range requests and CORS (simplest; the first version can start here); or
   through Fractal server (its list of datasets, its sign-in, a way to serve the files).
3. Where the conditions of a v2 plate are, if anywhere. The v3 explorer reads the
   per-image condition tables that the CellVoyager converter of this repository writes;
   v2 data may have none, or another convention.
4. A real v2 dataset to test on (path on this machine), and whether it can be written
   into (no: treat it as read only, as `FRACTAL_REAL_DATA`).
5. The names of the packages (proposed above).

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

### B. `fractal-explorer-v2` on a 0.4 fixture

- `src/lib/catalogue/v04.js`: the same records from `.zattrs`; no block is no error.
  The root: a plate or an image opened by URL (`#source=<URL of plate.zarr>`), until
  question 2 is answered.
- In the core: the AnnData reader opens Zarr format 2 too (`zarr.open` detects the
  format, or `open.v2`); zarrita reads its Blosc and Zstd chunks. `tables.js` accepts
  `fractal_table_version`. Both help v3 too, so they are core changes with unit tests.
- The fixture: `tests/fixtures/make_spike_fixture.py` of the v3 app, in 0.4
  (`ngff_version="0.4"`), with no Fractal blocks, in the environment
  `explorer-fixtures` (ngio 1.1.6). The same boxes and tables, so the expected numbers
  of the v3 tests apply.
- The page: the catalogue, Explore, the viewer and the tree, with `capabilities`
  `{ provenance: false, freshness: false }`.

Done when: on the 0.4 fixture, the catalogue lists the plate, wells, images and
tables; the heatmap of a feature table equals what polars computes (as
`tests/explore.spec.js` does for v3); a click on a point opens its object with the box
of its masking ROI table; then once on the user's real v2 dataset (question 4).

### C. How v2 data is reached

Per the answer to question 2. With Fractal server: a module like `lib/app.js` (the only
one that knows the server's API), its sign-in, and how the files are served. Plan it
with the user when the answer is in.

### D. CI, docs

A CI job for the v2 app (as the "Explorer" job of `.github/workflows/ci.yml`), its
README, and `docs/explorer.md` pointing here for v2.
