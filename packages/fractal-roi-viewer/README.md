# fractal-roi-viewer

The regions of an ngio ROI table over an OME-Zarr 0.5 image, in `@biongff/vizarr`.
The table is in AnnData, in Parquet or in CSV (the attribute `backend` of the table).
The design, and what was found while building it: `docs/roi-viewer.md`.

```
#source=<base URL of the data>&image=<path of the image>&table=<ROI table>&roi=<region>&view=<x,y,zoom>
```

A click on a region in the list moves the camera to it; a click on a region in the image
selects it in the list. The selection and the camera stay in the address, so a reload or
a shared link opens the same view.

## Run

```
npm install
# the fixture, with ngio 1.1.6 (in any Python environment that has it):
python tests/make_fixture.py tests/data
npm test              # the reader, node --test (tests/formats is in git: the same
                      # tables in the three formats, written by
                      # ../explorer-core/testing/make_tables.py)
npm run test:page     # the page in the Chrome of the machine (Playwright)
npm run check         # tsc
```

By hand: `node tests/serve.mjs tests/data 8997` and `npm run dev`, then
`http://localhost:5173/#source=http://127.0.0.1:8997/plate.zarr&image=A/01/0&table=nuclei_ROI_table&roi=2`.
