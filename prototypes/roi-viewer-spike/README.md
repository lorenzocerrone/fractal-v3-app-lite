# The ROI viewer spike (2026-12-09)

Throwaway code that backs `docs/roi-viewer.md` ("The check of 2026-12-09", "If vizarr
does not work as a library") and the viewer part of `docs/explorer.md` ("The spike in a
browser"). Nothing imports it; write the real page fresh and delete this folder when it
has its own tests on the same fixture.

## What is here

| file | what it does |
| --- | --- |
| `make_fixture.py` | Writes `data/plate.zarr` with ngio 1.1.6: OME-Zarr 0.5, wells A/01 (not sharded) and A/02 (sharded, shards 1024², chunks 256²), each image 1024² at 0.65 µm with four bright boxes at known pixels `[(y, x, h, w)] = [(100,120,80,60), (400,600,50,150), (700,200,120,120), (850,850,40,40)]`, a `nuclei` label, `nuclei_ROI_table` (masking, index `label`, `region: ../labels/nuclei`), `nuclei_features`, and a 10^6-row Parquet plate table (about 190 MB; delete those lines if you do not need it). |
| `plain_copy.py` | Adds `nuclei_ROI_plain` to an image: the ROI table with plain string arrays in place of ngio's nullable groups. The control case for the roi-selector check. |
| `serve.mjs` | Static server with CORS and range requests, ranges clamped at the end of the file: `node serve.mjs data 8997`. |
| `serve_noclamp.mjs` | The same, but it does not clamp, to show the `@zarrita/storage` 0.1.4 suffix-range failure: `node serve_noclamp.mjs data 8996`. |
| `index.html`, `main.js` | Viv 0.23 `MultiscaleImageLayer` + a deck.gl `PolygonLayer` of the regions read with zarrita 0.7.7, in pixels of level 0 (µm / pixel size). `?well=A/02&focus=2` moves the camera to region 2. |
| `check.cjs` | Opens both wells in headless Chromium and checks by the pixels of the canvas that each region's edge is red, the inside is the object and the outside is background. |
| `console.cjs` | Prints the console of the page (for the sharded well). |
| `vizarr_check.cjs`, `vizarr_check5.cjs` | Drive the BioNGFF vizarr app (built below, `vite preview` on port 4173): an image, a sharded image on both servers, the plate, `?anndata=` on the feature table. |
| `roi_import.cjs`, `roi_look.cjs` | The roi-selector path: select tool, "Import ROIs" (find the button by its text; the MUI tooltip changes its accessible name). |
| `z077.mjs`, `z050.mjs` | zarrita 0.7.7 reads ngio's `var/_index` (a `nullable-string-array` group: read `values`) and the `string` dtype; zarrita 0.5.0 does not ("Unknown or unsupported data_type: string"). |
| `shard_node.mjs` | Reads a sharded chunk with the zarrita that Viv bundles. |
| `*.png` | What the checks drew: the regions on both wells, the plate in vizarr, the failed import. |

## Run it

```
python -m venv .venv && .venv/bin/pip install "ngio==1.1.6" pyarrow
.venv/bin/python make_fixture.py data/plate.zarr
.venv/bin/python plain_copy.py data/plate.zarr/A/01/0
npm install
node serve.mjs data 8997 &
node serve_noclamp.mjs data 8996 &
npx vite --port 5173 --host 127.0.0.1 &
node check.cjs
```

Viv needs the selection built from the axes: index 0 on every axis that is not `y` or
`x`. A fixed `{ c: 0 }` fails on a 2D image with "Invalid indexer key: c".

## Building the BioNGFF vizarr app (for `vizarr_check*.cjs`)

BioNGFF/vizarr at commit `af36d42` (version 1.5.0), pnpm monorepo.

1. `git clone https://github.com/BioNGFF/vizarr` and, beside it,
   `git clone https://github.com/biongff/zod-ome-ngff` (branch `dev`, commit `6305cf6`).
   In this environment codeload.github.com answered 403, so the GitHub dependency of
   the monorepo could not be fetched; `biongff-vizarr-build.patch` points it at the
   clone with a pnpm override (`"zod-ome-ngff": "link:../zod-ome-ngff"`).
2. `pnpm install`.
3. The type check fails on two copies of `zod`; skip it and build each package with
   Vite: `npx vite build` in `viewer/`, `anndata-zarr/`, `roi-selector/`, then
   `sites/app/`.
4. `npx vite preview --port 4173 --host 127.0.0.1` in `sites/app/`.

None of this is needed to use `@biongff/vizarr` from npm in a new page; it was only to
check what the published app does with ngio data.
