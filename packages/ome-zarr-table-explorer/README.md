# ome-zarr-table-explorer

The explorer of the tables of plain OME-Zarr: a static page (React + Vite) that reads a
plate, a well or an image of OME-Zarr 0.4 (Zarr v2) or 0.5 (Zarr v3), and its ngio
tables, over HTTP. No Fractal block and no `fractal_dataset.json` are needed: Fractal v2
data is one case. The plan and what was found while building it: `docs/explorer-v2.md`.
Most of the page is the core it shares with the v3 explorer (`packages/explorer-core`).

```
#source=<URL of the folder>&node=<plate.zarr, or a well or an image in it>&table=<table>&view=<JSON>
#source=<URL of the folder>&node=<…>&tree=<path>               the tree of the OME-Zarr
```

The address bar takes the URL of the OME-Zarr itself (`https://host/data/plate.zarr`)
and splits it. The server must answer range requests and allow the origin of the page
(CORS).

- **Tables**: the plates, wells, images and tables of the node; the kind, format and
  region of each table. ngio's tables (`backend`, `table_version`) and those of
  Fractal v2 (`fractal_table_version`, AnnData).
- **Tree**, **Explore a feature table**, **a click on a point**: as in the v3 explorer
  (its README). The conditions come from the `condition_table` tables of the images,
  in CSV, AnnData or Parquet.
- What plain OME-Zarr cannot say is not shown: the task that wrote a table, whether a
  plate table is out of date, a Fractal record.

## Run

```
pixi run -e explorer ome-explorer-build     # dist/, for any static host
pixi run -e explorer ome-explorer-dev       # Vite, http://localhost:5173
```

## Test

| task | what |
| --- | --- |
| `ome-explorer-unit` | the catalogue (`src/lib/**/*.test.js`), with `node --test` |
| `ome-explorer-test` | the page in Chrome on the plain fixture, in OME-Zarr 0.4 and 0.5: the catalogue, the heatmap against polars, the conditions, a click on a point, the tree |
| `ome-explorer-test-real` | local only: a small copy of the plate that `OME_EXPLORER_REAL_DATA` names (read only) |

Each runs with `pixi run -e explorer <task>`. The fixtures are written the first time,
in `tests/data` (not in git), by the environment `explorer-fixtures`:
`tests/fixtures/make_plain_fixture.py` (the spike plate of the v3 explorer, with no
Fractal part, its condition tables in AnnData in 0.4 and Parquet in 0.5) and
`tests/fixtures/copy_plate.py` (4 wells of a real plate, their coarsest levels and
their tables, and a plate table joined with ngio). The ports are 4337 and 8437, or
`OME_EXPLORER_PAGE_PORT` and `OME_EXPLORER_DATA_PORT`.

## Layout

```
src/App.jsx                    the page: the address, the catalogue, the tabs
src/components/                OpenBar (the URL of an OME-Zarr), Summary
src/lib/catalogue/plain.js     the only reader of OME-Zarr metadata in this app: 0.4 and 0.5
```
