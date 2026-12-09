# The explorer spike (2026-12-09)

Throwaway code that backs the numbers in `docs/explorer.md` ("The spike in a browser" and
"Plotly in the spike"). It is not part of any package, nothing imports it, and the
package `packages/fractal-explorer` should be written fresh, not grown from it. Delete
this folder once the explorer has its own tests on the same fixture.

## What is here

| file | what it does |
| --- | --- |
| `make_fixture.py` | Writes `data/plate.zarr` with ngio 1.1.6: OME-Zarr 0.5, wells A/01 (not sharded) and A/02 (sharded), each image 1024² at 0.65 µm with four bright boxes, a `nuclei` label, `nuclei_ROI_table` (masking) and `nuclei_features`; and the plate table `tables/big_features` in Parquet, 10^6 rows × 44 columns (`row`, `column`, `path_in_well`, `label`, `feat_0`…`feat_39`). About 190 MB. |
| `serve.mjs` | A static server with CORS, range requests, suffix ranges and ranges clamped at the end of the file: `node serve.mjs data 8997`. Python's `http.server` does not do ranges and will not work. |
| `worker.js` | The engine, as a Web Worker: hyparquet reads 4 columns of the plate table as typed arrays, a polygon filter makes a mask, a mean by well over 384 wells. |
| `tables.html`, `tables.js`, `tables.cjs` | The worker plus a deck.gl `ScatterplotLayer` of 10^6 points; `tables.cjs` drives it in headless Chromium and prints the timings. |
| `plotly.html`, `plotly_spike.js`, `plotly.cjs` | The same worker, then Plotly.js 4.3.1: two `scattergl` traces (kept, filtered out), `Plotly.react` for a filter change, a lasso drag, a histogram, a 16 × 24 heatmap and a 200 × 200 `histogram2d`. `node plotly.cjs "100000:two,1000000:two"`. The mode `one` (one trace with a colour array) did not finish at 10^6 points. |
| `shot_scatter.png`, `shot_plotly.png` | What the two pages drew. |
| `ngio_plate_table_region.py`, `ngio-issue.md` | The reproduction, and the text of the issue the user posted to ngio: `concatenate_image_tables_as` + `add_table` on a plate keeps `region: ../labels/<name>` of an image table; a plate table should have `region: None`. |

## Run it

```
python -m venv .venv && .venv/bin/pip install "ngio==1.1.6" pyarrow
.venv/bin/python make_fixture.py data/plate.zarr
npm install
node serve.mjs data 8997 &          # the data, on another origin than the page
npx vite --port 5173 --host 127.0.0.1 &
node tables.cjs                     # deck.gl timings
node plotly.cjs "100000:two"        # Plotly timings; 10^6 takes minutes on software WebGL
```

Headless Chromium runs WebGL in software (SwiftShader), so absolute draw times are
pessimistic; compare libraries with each other, not with a laptop.

## What carries over to the package

- The reading pattern of `worker.js`: `asyncBufferFromUrl` → `parquetMetadataAsync` →
  `parquetRead({ columns, onChunk })` into preallocated typed arrays. Only the requested
  column chunks are fetched (6–11 MB of 188 MB).
- `row` arrives as a string column (`"A"`…`"P"`), `column` as an integer; the group id
  of a well is `rowIndex * 24 + column - 1`.
- Plotly accepts typed arrays for `x` and `y`. Split kept and filtered-out rows into two
  traces; a per-point colour array is far too slow at 10^6.
