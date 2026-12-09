# fractal-explorer

The explorer of the feature tables of a Fractal v3 dataset: a static page (React +
Vite) that reads OME-Zarr 0.5 and ngio tables over HTTP. The design, the decisions and
what was found while building it: `docs/explorer.md`.

```
#source=<base URL of the data>&node=<path>&table=<table>&view=<JSON>
#app=<dataset>&node=<path>&table=<table>&view=<JSON>        in the Fractal app
#source=<base URL of the data>&tree=<path>                   the tree of the dataset
```

- **Tables**: the plates, wells, images and tables of a node, the task that wrote each
  table, and whether a plate table is out of date.
- **Tree**: the dataset as a tree, a search and filters by kind; the Fractal record of
  a node, what it holds and its block; an image or a label in vizarr.
- **Explore a feature table**: filters in order with the count after each, a scatter
  plot with a lasso, a histogram, the heatmap of the plate, the conditions of the
  images, export and a share link. The work runs in a Web Worker.
- **A click on a point** opens its object in vizarr (`@biongff/vizarr`): its image, its
  label, the camera on it and a box around it, from a masking ROI table of the label,
  or else from `centroid_x`/`centroid_y` and `area`.

The Fractal app serves the build under `/explorer/`; "Explore tables" on a plate, a well
or an image opens it there (`#app=`), and the page asks the app where the files are.

## Run

Through pixi, from the root of the repository:

```
pixi run -e explorer explorer-build      # dist/, which the app serves under /explorer/
pixi run -e explorer explorer-dev        # Vite, http://localhost:5173
```

By hand on the spike fixture, after a first `explorer-test` has written it:

```
node tests/serve.mjs tests/data 8417     # the data, with range requests
node tests/serve.mjs dist 4317           # the built page
# http://127.0.0.1:4317/#source=http://127.0.0.1:8417/spike
```

`VITE_ROI_VIEWER_URL`, at build time, is the address of the ROI viewer page
(`packages/fractal-roi-viewer`); with none, outside the app, a ROI table has no link.

## Test

| task | what |
| --- | --- |
| `explorer-unit` | the pure modules (`src/lib/**/*.test.js`), with `node --test` |
| `explorer-test` | the page in Chrome on the spike fixture: the catalogue, a plate table of 10^6 rows, the viewer, the tree |
| `explorer-test-tasks` | a plate that the real tasks write, its plate table, and the explorer in a real app through its data service |
| `explorer-test-demo` | the demo dataset of the app |
| `explorer-test-real` | local only: a CellVoyager acquisition named by `FRACTAL_REAL_DATA` |

Each runs with `pixi run -e explorer <task>`. The browser tests use the Google Chrome of
the machine. The fixtures are written the first time, in `tests/data` (not in git),
by the environment `explorer-fixtures` and the task environments. The ports are 4317
and 8417, or `EXPLORER_PAGE_PORT` and `EXPLORER_DATA_PORT`.

`tests/fixtures/ngio-plate-table-region/` holds the reproduction of an ngio issue: a
plate table made by ngio's own path keeps the `region` of an image table.

## Layout

```
src/App.jsx                 the page: the address, the catalogue, the tabs
src/components/             Explore (a feature table), TableCatalogue, DatasetTree,
                            Viewer (vizarr, loaded on first use), Plot
src/lib/catalogue/          the only reader of OME-Zarr 0.5 metadata; table kinds
src/lib/tables/             Parquet, AnnData, CSV; the conditions of the images
src/lib/engine/             the worker: filters, scatter, histogram, plate, export
src/lib/plots/              the only module that knows Plotly
src/lib/locate.js           from a row to its object: image, label, box
src/lib/tree.js             the tree of the dataset
src/lib/app.js              the only module that knows the API of the Fractal app
src/lib/viewer/deck.js      deck.gl for a layer over vizarr (a copy of the app's)
```
