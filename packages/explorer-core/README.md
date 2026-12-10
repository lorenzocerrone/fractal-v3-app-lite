# explorer-core

The core of the explorers of tables in OME-Zarr, shared by two apps:
`packages/fractal-explorer` (Fractal v3) and the explorer of plain OME-Zarr
(`docs/explorer-v2.md`). It knows no OME-Zarr version and no Fractal block of its own:
an app reads the metadata and gives it a catalogue (`src/lib/catalogue/catalogue.js`).

```
src/components/             Explore (a feature table), TableCatalogue, DatasetTree,
                            Viewer (vizarr, loaded on first use), Plot, Floating
src/explorer.css            the style of the page
src/lib/catalogue/          the catalogue interface; HTTP reads; table kinds; freshness text
src/lib/tables/             Parquet, AnnData, CSV; the conditions of the images
src/lib/engine/             the worker: filters, scatter, histogram, plate, export
src/lib/plots/              the only module that knows Plotly
src/lib/locate.js           from a row to its object: image, label, box
src/lib/tree.js             the tree of the dataset
src/lib/view.js, fragment.js the view and the address
src/lib/viewer/deck.js      deck.gl for a layer over vizarr (a copy of the app's)
```

What an app gives the components, beside the catalogue: `roiViewer` (how a ROI table
links to a viewer of its regions, or null) to `TableCatalogue` and `DatasetTree`;
`readBlock` (the Fractal block of a label, or none) and `about` (a line under the tree)
to `DatasetTree`.

## How an app uses it

A dependency `"explorer-core": "file:../explorer-core"`; imports by path,
`explorer-core/components/Explore.jsx`. The core has no `node_modules`: its npm
packages are peer dependencies, the app's. So the app's Vite config lists them in
`resolve.dedupe`, and its unit tests run with `node --preserve-symlinks`, so that the
core's imports resolve to the app's one copy.

## Test

`pixi run -e explorer explorer-core-unit` (its pure modules, with `node --test`), or
`explorer-unit`, which runs those of the core and of the v3 app together.
