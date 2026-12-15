# The ROI viewer: the regions of a ROI table, on the image, in vizarr

A design for a prototype, built in part: see "Where it stands" just below. It is one of two projects that came out of one
proposal; the other is the explorer of feature tables (`docs/explorer.md`). This one is
small: open an image in vizarr, on a page of its own, with the regions of one of its ROI
tables drawn over it.

## Where it stands (2026-12-09, second session)

Built in `packages/fractal-roi-viewer/` (README there): phase 1 for this page (the reader,
on a fixture written by ngio), and phase 2 (the page with `@biongff/vizarr` 1.5.0 from npm,
the regions drawn, the camera on `roi=`, checked by the pixels in Chrome), and phase 3
(the clicks both ways, the view in the address).

**Phase 5 is built in the app**: the regions are a plugin of the viewer window,
`ui/src/lib/viewer/vizarr/regions.jsx` ("The regions of a ROI table" in
`docs/viewer.md`), drawn as a deck.gl layer through `deck.js`. The ROI table of an image
has "Open in vizarr". The example task `segment` writes a masking ROI table of its
label, so the demo has one in each image, and the UI test opens it.

**Main has `@biongff/vizarr` now** (`3f28e8c`, rebased on): the viewer window of the app
loads the same `Vizarr` component, 1.5.0 from npm, and has one place where a page adds to
it, `ui/src/lib/viewer/vizarr/plugins.js` ("A place for what draws over an image" in
`docs/viewer.md`). Phase 5 is a plugin there; see "Phases".

**Found while building, and changing the design below:**

- **The coordinates: micrometres.** vizarr's view is in physical units: it reports the
  bounds of an image of 1024 pixels at 0.65 µm as 0 to 665.6, `"micrometer"`. A region
  goes in as ngio writes it. A test shows that drawn in pixels of level 0, as the Viv
  spike drew, the regions miss their objects.
- **`additionalLayers` cannot take a layer of the page.** The npm package bundles its
  own deck.gl 9.0.41 and luma.gl 9.0.28 in `dist/` and imports neither by name. A layer
  built with the page's deck.gl is a second copy; its shaders do not link in vizarr's
  renderer ("Error during linking: Vertex shader is not compiled"), and nothing is drawn.
  npm cannot dedupe a copy inside a bundle. So the page draws the regions as **SVG over
  the canvas**, placed from the camera that `onViewStateChange` reports and the size of
  the canvas from `onViewerStateChange`, with `pointer-events: none`. Only existing props,
  and no deck.gl in the page. A report for BioNGFF after the proof of concept: build the
  library with deck.gl external (a peer), so `additionalLayers` works from a host.
  **Main found a way round** (A27 of `docs/bugs.md`): its window takes layers from
  `ui/src/lib/viewer/vizarr/deck.js`, which registers the shader hooks for the second
  copy and lets a luma.gl buffer of either copy count as one. With it a `PolygonLayer`
  draws on vizarr. So in the window the regions can be a layer or this SVG: phase 5
  chooses. The workaround is tied to deck.gl 9.0 and luma.gl 9.0; the SVG is tied to
  nothing but the camera.
- **A controlled `viewState` loops.** vizarr adds the size of the canvas to the view state
  it is given, and reports it back without it: passed back as the prop, it renders
  forever and reloads the source. The page passes no `viewState`; it moves the camera
  with the `setViewState` of `onViewerStateChange`. Likewise `sources` must be the same
  array from one render to the next.
- **The `@vivjs/loaders` patch is not needed**: the npm package is already bundled.
- **ngio writes the integer index `label` as a `nullable-string-array`** too, with
  `index_type: "int"` in the table's attributes, and `X` as float64. `region` is
  `{"path": "../labels/nuclei"}`.
- In zarrita 0.7 the error of a missing node is `NotFoundError`.
- **The clicks need no deck.gl either.** `onPluginClick` gives the point in the view
  (micrometres); the page finds the smallest region that holds it, selects it, and
  returns `true` so that vizarr does nothing more. A click on no region clears the
  selection and returns `false`. `onPluginHover` and `pluginCursor` give the pointer over
  a region. A click in the list moves the camera; a click on the image does not.
- **The view in the address** is `view=x,y,zoom`, written 300 ms after the camera rests.
  On load it wins over `roi=`, and it is placed only once vizarr has drawn the image:
  vizarr fits the image first, and a camera set before that is lost.
- Vite 8 refuses a second dev server for the same folder, so the tests run on the build
  (`vite preview`), which a dev server for a demo does not block.

## Start here: for the session that builds the ROI viewer

This branch, `claude/roi-viewer`, was cut from main at `1324b76` on 2026-12-09 with
everything the prototyping session found. The explorer of feature tables is a separate
project on the branch `claude/explorer-dashboard`, built in its own session.

**First, settle one question with the user.** The design below is a page of its own with
`@biongff/vizarr`. Since it was written, main got a viewer panel inside the app (Svelte,
one plane at a time). Drawing the regions on that panel is now the smaller job. See
"What changed on main the same day" and ask which to build first. Everything else on
this page holds for both; only "The parts" and phases 2, 3 and 5 differ.

**Read first:** this page; `docs/viewer.md` on main (the panel, and "Who serves the
pixels": the data service); `prototypes/roi-viewer-spike/README.md` (a working Viv page
with the regions drawn and checked by pixels, the fixture, and how the vizarr app was
built); the ngio ROI table spec (`docs/table_specs/` in the ngio repository, v1.1.6).

**Settled, do not reopen without the user:** read only; Fractal data in OME-Zarr 0.5;
tables per the ngio spec; the page reads the ROI table itself with zarrita ≥ 0.7.7 (not
`@biongff/roi-selector`); no contact with BioNGFF during the proof of concept: work only
through vizarr's existing props.

**Facts that cost time to find** (details below):

- A region is in micrometres from the image origin (`x_micrometer`, `y_micrometer`,
  `len_x_micrometer`, `len_y_micrometer`, plus `z`). Pixels of a level are micrometres
  over that level's `scale`. Whether vizarr's `additionalLayers` want pixels or physical
  units is not known: check it first.
- ngio's ROI table: `X` is a float32 2D array, column names in `var/_index`, region
  names in the `obs` index; both indexes are groups (`values` + `mask`), not arrays. The
  index is `label` for a masking ROI table and `FieldIndex` for a ROI table; `type` and
  `region` are in the table's attributes. That is the backend `anndata`, ngio's default.
  A ROI table in the backend `parquet` or `csv` is one file in the group of the table
  (`table.parquet`, `table.csv`), with the index as a column named by `index_key`: a
  converter writes its fields of view in CSV. The reader takes the three, by the
  attribute `backend` (a table with none is in AnnData), and reads the file whole,
  Parquet with hyparquet. A table in JSON is refused, with the formats that are read.
- `@biongff/roi-selector` and `@biongff/anndata-zarr` pin zarrita 0.5.0, which fails on
  Zarr v3 `string` and on those groups: unusable on ngio tables.
- `@biongff/vizarr` 1.5.0 depends on deck.gl ~9.0 (not a peer): a layer must come from
  that same copy. Its `@vivjs/loaders` 0.17.2 is patched in the monorepo and not on npm;
  a bundler may stop on two unused imports.
- The data service puts the token in the path, names only the origins it was given, and
  clamps ranges: sharded images work. Serve the page from the app's origin.
- Viv: build the selection from the axes (index 0 on non-y/x axes).
- On main, `cellvoyager-converter` writes ROI tables through ngio; no task writes a
  masking ROI table yet; the example tasks write tables in their own format.

Decided on 2026-12-09:

- **A page of its own**, opened from the app in a new tab. Not a panel of the tab
  Dataset.
- **vizarr of BioNGFF** (https://github.com/BioNGFF/vizarr), where the development of
  vizarr goes on, as a library: the React component `Vizarr` of the npm package
  `@biongff/vizarr`. React for the page, as for the explorer.
- **No change upstream for the proof of concept.** What vizarr lacks for this page, the
  page does itself, through the extension points that vizarr already has. Nothing is
  reported or proposed to BioNGFF during the proof of concept.
- **Read only.** The page shows regions; it does not draw, edit or save them.
- Data that Fractal processed, in OME-Zarr 0.5; tables in the ngio table specification.

## What changed on main the same day, and the first question to settle

The refactor of the app landed on main on 2026-12-09, after this design was written.
Two things in it bear on this project (`docs/viewer.md`):

- **The data service exists.** `fractal-system-task serve`, started by the runner, asked
  for by `POST /api/datasets/{dataset}/files`. See "What the data must give" below.
- **The app has a viewer of its own, in the page.** The record of a plate, a well, an
  image or a label shows a view: one plane, the channels, the contrast, a level of the
  pyramid, a label over its image. Svelte, `zarrita` 0.7.7 and `ome-zarr.js` 0.0.23, in
  `packages/fractal-app-lite/ui/src/lib/viewer/`. It reads a whole plane at one level,
  with no tiles, and its page says: "no table, no points, no shapes".

So there are now two places for the regions of a ROI table:

| | a page with vizarr (this design) | the viewer panel of the app |
| --- | --- | --- |
| what draws | `@biongff/vizarr` (React, deck.gl 9.0, MUI) | the Svelte panel of main |
| pan and zoom on a large image | yes, tile by tile | no: one plane at one level, a zoom of its pixels |
| new dependencies | React, vizarr, deck.gl, MUI | none: an SVG or canvas overlay on the plane |
| the regions | a `PolygonLayer` in `additionalLayers` | rectangles in pixels of the level shown: micrometres over the pixel size of that level |
| where the user is | a new tab | the record of the image, where the table is listed |

The user chose "a page of its own" before the panel existed. **Confirm with the user
first** whether that still holds. A reasonable order is the panel first (small, no new
stack, uses the same table reader), then the vizarr page when pan and zoom on large
images is needed. The table reader of ngio ROI tables (below) is needed either way.

Also, `docs/viewer.md` on main says that npm has vizarr 0.3.0 only. That is the
package `vizarr` of hms-dbmi. BioNGFF publishes `@biongff/vizarr` 1.5.0 on npm, the
one this design uses.

## What it does

1. The dataset pane of a project has a button on an image, and on a ROI table of an
   image: "Open in viewer". It opens
   `<viewer>/#source=<base URL of the data service>&image=<path>&table=<name>&roi=<name of a region>`.
   The base URL holds the token, so it is in the fragment.
2. The page shows the image in vizarr, with its channels, its labels and vizarr's own
   controls.
3. Beside it, the ROI tables of the image (from the list of its tables and the `type`
   of each) and the regions of the chosen table.
4. The regions of the chosen table are drawn over the image.
5. A click on a region in the list moves the camera to it. A click on a region in the
   image selects it in the list. Both go to the URL, so a view can be shared.

## How: the extension points of vizarr

The component `Vizarr` of `@biongff/vizarr` 1.5.0 has, in its published types:

| prop | use here |
| --- | --- |
| `sources` | the URL of the image |
| `additionalLayers?: Layer[]` | a deck.gl `PolygonLayer` of the regions |
| `viewState`, `onViewStateChange` | the camera: move it to a region, keep it in the URL |
| `onPluginClick?: (coordinate) => boolean` | a click on the image, in the coordinates of the view; the page finds the region under it |
| `onPluginHover` | the region under the pointer |

The page reads the ROI table itself, with zarrita 0.7.7, and gives vizarr the layer.

**Coordinates.** A region is in micrometres from the origin of the image
(`x_micrometer`, `y_micrometer`, `len_x_micrometer`, `len_y_micrometer`). The spike on
Viv drew them in pixels of level 0: micrometres over the pixel size. vizarr places an
image with a model matrix built from its coordinate transformations, so its coordinates
of view may already be physical. Which one the layer needs is the first thing to check
when the page is built (phase 2).

## Why not the ROI selector of vizarr

The monorepo of BioNGFF has a package `roi-selector`, which finds the ROI tables of an
image and imports them. It does not fit, for three reasons found on 2026-12-09:

- **It cannot read a table of ngio.** It pins zarrita 0.5.0, which does not decode the
  data type `string` of Zarr v3 ("Unknown or unsupported data_type: string"). Every
  text column that ngio writes through zarr-python 3 is of that type: the names of the
  columns of `X` and the names of the regions. zarrita 0.7.7 decodes it.
- **It does not read the nullable encoding of ngio.** ngio writes `var/_index` and the
  index of `obs` as a group of encoding `nullable-string-array` (or a nullable integer),
  with `values` and `mask`. `roi-selector` opens them as arrays. `anndata-zarr`, the
  sibling package, fails on the same point ("Expected node of kind array, found
  group").
- **It is a tool for drawing.** The regions of a table come in through the select tool,
  a dialog and a checkbox, and become regions that the user can edit. Here a link opens
  one table, read only, on one region.

So the page reads the table itself. These are reports for BioNGFF after the proof of
concept.

## What the data must give

HTTP, CORS for the origin of the page, and range requests, ended at the end of the file
when the range goes past it. `@biongff/vizarr` 1.5.0 pins `@zarrita/storage` 0.1.4,
which reads the index of a shard past the end of the file. On a server that answers
with the bytes up to the end, as nginx, S3 and RFC 9110 do, it works. On one that sends
a `Content-Length` it cannot fill, a sharded image fails with
`ERR_CONTENT_LENGTH_MISMATCH`.

The data service of main does what is needed (read in
`packages/fractal-system-tasks/src/fractal_system_tasks/serve.py`, not yet run against
vizarr):

- Files are `<base URL>/<path>`, with the base URL `http://127.0.0.1:<port>/<token>`:
  the token is in the path. No header is needed.
- A range is ended at the end of the file, a suffix range is answered, and only a range
  that starts past the end is 416.
- CORS names only the origins that the server was given and allows the header `Range`.
  So the page is served by the app (under `/viewer/`), or the app passes its origin.
- It stops after 15 minutes with no request; a new server has a new address.

## The check of 2026-12-09

The app of the BioNGFF monorepo (`sites/app`, version 1.5.0, commit `af36d42`), built
from source, in headless Chromium, on the plate of the spike of `docs/explorer.md`: two
wells of OME-Zarr 0.5 written by ngio 1.1.6, one with sharded arrays, a label, a masking
ROI table and a feature table in each image.

| what | result |
| --- | --- |
| an image, no shards | drawn, no error |
| an image, sharded, a server that ends the range at the end of the file | drawn, no error |
| the same, a server that does not | fails: `ERR_CONTENT_LENGTH_MISMATCH` |
| the plate | drawn as a grid of the two wells, no error |
| the label of the image | listed in the panel; not turned on in the check |
| the ROI table, through the select tool and "Import ROIs" | listed (4 regions, `masking_roi_table`); the import draws nothing: "Could not read var index", "No ROIs were imported" |
| the same table, copied with plain string arrays as indexes | the same failure: zarrita 0.5.0 does not decode `string` |
| the feature table, `?anndata=` | "Could not read feature names": a group where an array was expected |

The build needed one change, local to the check: the dependency `zod-ome-ngff`, which
the monorepo takes from GitHub, came from a clone, and the type check was skipped
(two copies of `zod`). Nothing of it is part of the design.

## The parts

As built (see "Where it stands" for why it differs from the first design):

```
packages/fractal-roi-viewer/
  package.json        react 18, @biongff/vizarr 1.5.0, its peers (MUI 7, emotion),
                      zarrita 0.7.7, hyparquet; no deck.gl
  src/rois.ts         the ROI tables of an image, and the regions of one: ngio AnnData,
                      with the nullable encoding, Parquet (hyparquet) and CSV
  src/geometry.ts     a region in the view (micrometres), the view on the canvas, the
                      camera on a region
  src/Regions.tsx     the regions as SVG over vizarr's canvas
  src/App.tsx         the page: Vizarr, the list, the state in the fragment
  tests/              the reader (node --test) and the page (Playwright), on the fixture
                      of tests/make_fixture.py
```

- **deck.gl.** The npm package of vizarr bundles its own; the page uses none (above).
- **The patch of vizarr** (`@vivjs/loaders`) is not needed with the npm package.
- **The reader** is about 50 lines: `X`, the names of its columns, the names of the
  regions. It is the same code as the table reader of the explorer, for ROI tables
  only. The two stay separate until the explorer has its reader; then the viewer takes
  it.
- In the app, the regions are a plugin of the viewer window (phase 5), not a page of
  their own: `rois.ts` and `geometry.ts` go there as they are.

## With the app

- The data service of a dataset: `POST /api/datasets/{dataset}/files`, on main.
- The dataset pane knows from the node records which nodes are tables, and their image.
  It does not know the kind of a table (that is in the attributes of the table, which
  the app does not read), so the button is on each image and on each table, and the page
  says when a table is not a ROI table.
- The page opens in a new tab. Nothing of vizarr or React goes into the page of the
  app.

## If vizarr does not work as a library

The proof of concept has two ways back, both checked on 2026-12-09:

- **Viv directly**, as in the spike of `docs/explorer.md`: Viv 0.23 and a
  `PolygonLayer` drew the regions in the right place, on both wells. vizarr's controls
  of channels and of contrast, and the plate, are then to build.
- **The app of vizarr with no regions.** The app reads `?viewState=` from its URL, so
  a link can open an image on one region, with no box drawn. The list of regions is then
  in the page of the app.

## Phases

0. **The check.** Done on 2026-12-09: see above.
1. **Tables that a tool reads**, shared with the explorer. On main, `cellvoyager-converter`
   writes the ROI tables of each image through ngio's writer; the example tasks still
   write a format of their own. No task writes a masking ROI table yet. The fixture of
   the spike (`prototypes/roi-viewer-spike/`) has one, written by ngio.
2. **The page, alone.** Vite, React, `@biongff/vizarr` on the plate of the spike: the
   build passes, one image is drawn. Then the reader and the layer: the regions on the
   image, checked by the pixels of the canvas as in the spike, which also answers the
   question of the coordinates. Done when: a Playwright test opens an image with
   `table=` and `roi=`, finds the camera on the region and its rectangle drawn.
3. **The clicks.** A click in the list and on the image, both ways; the state in the
   URL. Done when: a Playwright test clicks a region in the image and finds its row
   selected, and a reload keeps the view.
4. **The data service.** Done on main. Left: the origin of the page, and a test that
   vizarr draws a sharded image through the real server.
5. **In the app: a plugin of the viewer window.** Built; what follows is the plan
   it followed. A hook in
   `ui/src/lib/viewer/vizarr/plugins.js`, after `probe.js`, which is the one to copy. It
   reads `table=` and `roi=` from `query` and the table at `${source}/tables/<name>` with
   `rois.ts`; draws the regions as `layers` (from `./deck.js`) or as
   the SVG of `Regions.tsx` in its `panel`; answers `onClick`, `onHover` and `cursor`
   with `regionAt`; moves the camera with `setView` and `cameraOn`. The list of regions
   is its `panel`. `probe.js` reads `view=x,y,zoom` in the same form as this page;
   the plugin writes it too. Then the button "regions" on a ROI table in the dataset pane. Done when: a
   Playwright test of the app opens the window on a ROI table of the demo, finds the
   regions on their objects by the pixels, and clicks one both ways. The page of
   `packages/fractal-roi-viewer` then stays as the bench of the reader, or goes.

Phases 2 and 3 need no change on main: the fixture of the spike and a static server
are enough.

## Open questions

- ~~The coordinates of `additionalLayers`~~: micrometres, answered in phase 2.
- **The camera and vizarr's menu.** The camera on a region centres it on the canvas,
  part of which is under vizarr's menu. vizarr's own fit leaves room for the menu
  (`insetLeft`); the page could do the same.
- **A 3D image.** A region has `z_micrometer` and `len_z_micrometer`; vizarr shows one
  plane. The page draws the regions that cross the plane in view, or all of them. One
  plane first, with all regions.
- **A plate.** vizarr draws a plate as a grid. Regions over a plate need the place of
  each image in the grid. Later.
