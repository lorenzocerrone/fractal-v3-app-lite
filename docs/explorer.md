# The explorer: the feature tables of a Fractal dataset, in the browser

A design for a prototype, built in phases (see "Phases"); what is left is in
`docs/roadmap.md`, "The explorer of feature tables". It is the successor of
[fractal-feature-explorer](https://github.com/fractal-analytics-platform/fractal-feature-explorer).

The first proposal had two parts: feature tables, and the regions of ROI tables drawn on
the image. They are two projects since 2026-12-09. This page is the explorer of feature
tables. The regions are in `docs/roi-viewer.md`: a page of vizarr, opened from the app.

Since 2026-12-10 most modules named on this page as `src/...` (the engine, the tables,
the plots, `locate.js`, `tree.js`, the components but `App`, `OpenBar` and `Summary`)
are in `packages/explorer-core/src/`, at the same paths, shared with the explorer of
plain OME-Zarr: `docs/explorer-v2.md`.

## Start here: for the session that builds the explorer

This branch, `claude/explorer-dashboard`, was cut from main at `1324b76` on 2026-12-09 with
everything the prototyping session found. The ROI viewer is a separate project on the
branch `claude/roi-viewer`, built in its own session; the two share no code until the
explorer has its table reader (see `docs/roi-viewer.md`, "The parts").

**Read first:** this page; `docs/viewer.md` ("Who serves the pixels": the data service
the explorer reads from); `docs/explorer-mocks/README.md` (the screens);
`packages/fractal-explorer/README.md` (how to run and test the package); the ngio table specs (`docs/table_specs/` in the ngio
repository, v1.1.6).

**Settled, do not reopen without the user:** React + Vite, built to static files, in
`packages/fractal-explorer`; no server of its own; OME-Zarr 0.5 and Fractal v3 data only;
hyparquet for Parquet and our own AnnData reader on zarrita ≥ 0.7.7; the engine in a Web
Worker; Plotly.js (custom bundle) behind `src/lib/plots`, points up to about 3 × 10^5
and a density above; the view in the URL fragment; served by the app under
`/explorer/`; large tables are one Parquet plate table with `region: None`; the ngio
spec is the source of truth; the dataset tree and an image viewer were not in the first
version (asked for by the user on 2026-12-09, and built: "The viewer and the tree, as
built").

**Order of work:** phase 4 (the package, its pixi environment, the catalogue on the
spike fixture and on the demo; built, see "Phase 4, as built"), then phase 6 (built
on the spike fixture, see "Phase 6, as built") on the spike fixture (it has a 10^6-row
plate table), then phase 1 (fixtures written by the real tasks; built, see "Phases 1
and 5, as built") and phase 5 (the plate-table task; built, same section). Phases 2 and
3 are done. Each phase below has its "done when".

**Ask the user before deciding:** nothing open now.

**Decided with the user on 2026-12-09:** in the app, the explorer asks the app itself
for a new address of the data service, as the vizarr window of the app does (see "In
the Fractal app, as built"). The plate-table task is in
`basic-analysis-tasks`. The example tasks stay as they are and are not made ready for
the explorer: its fixtures come from `basic-analysis-tasks`.

**Facts that cost time to find** (details in the sections below):

- The data service puts the token in the path (`<base URL>/<path>`), allows only the
  origins it was given, and clamps ranges as RFC 9110 says. Serve the explorer from the
  app's origin or every read is a CORS error.
- zarrita < 0.7 cannot decode Zarr v3 `string`; ngio writes `var/_index` and the `obs`
  index as groups (`values` + `mask`, encoding `nullable-string-array` or a nullable
  integer), not arrays. `@biongff/anndata-zarr` reads neither.
- In the Parquet plate table, `row` is a string (`"A"`), `column` an integer; ngio's
  plate paths zero-pad columns (`"01"`). `create_empty_plate` writes 0.4 unless given
  `ngff_version="0.5"`.
- ngio's own plate-table path writes the wrong `region` (issue posted upstream; the
  text and its reproduction: `packages/fractal-explorer/tests/fixtures/ngio-plate-table-region/`); the
  plate-table task sets `region: None` itself, and the explorer ignores `region` on a
  plate table.
- Plotly: split kept and filtered-out points into two `scattergl` traces; one trace with
  a per-point colour array does not draw 10^6 points.
- Python's `http.server` ignores `Range`; use `packages/fractal-explorer/tests/serve.mjs` or
  the real data service in tests.

Decided on 2026-12-09:

- **A page with no server of its own**, as vizarr is. It reads everything over HTTP:
  the images, the labels, the tables and the Fractal metadata. So the same page works
  on the data service of this application, on a static server, and on a dataset that
  Fractal processed and that an archive now serves.
- **Data that Fractal processed**, in **OME-Zarr 0.5**. Not generic OME-Zarr, and not
  0.4. 0.6 and 1.x come later, behind the same interface (see "The versions").
- **Large tables are one Parquet table for a plate**, which a task writes once. The
  page loads only the columns it needs. A table split into parts comes later.
- **The ngio table specification is the source of truth** for every table the
  explorer reads (https://biovisioncenter.github.io/ngio/stable/table_specs/overview/).
  It will move to a specification of its own later. The explorer follows it and adds
  no convention of its own.
- **Scale is a later question.** Many images mean many small requests. The answer is
  consolidated Zarr metadata and consolidated tables, written by the data side, and
  not a cleverer page.
- A new package of this repository, `packages/fractal-explorer`: **React**, built to
  static files. React because the viewer of images that it may embed later,
  `@biongff/vizarr`, is a React component.
- The app starts the data service of a dataset (`docs/viewer.md`, "Who serves the
  pixels": on main since 2026-12-09). The explorer assumes the data is reachable over
  HTTP, and knows nothing of the app.
- **A page of its own.** A button in the dataset pane of a project opens the explorer on
  that dataset. A tree of the dataset in the explorer is wanted, but is not needed for
  the first version.
- **An image viewer in the explorer is a wish, not a need.** A click from a point of a
  plot to its object in the image comes after the tables, and the UI has no mock yet.
- Fractal v3 only. For plain OME-Zarr 0.4 and 0.5 with ngio tables (Fractal v2 data
  among it), a second app on a shared core, built on 2026-12-10:
  `packages/ome-zarr-table-explorer`, `docs/explorer-v2.md`.

## What it does

1. **Open a dataset from a URL**: the dataset, one plate, or one image.
2. **Find the tables**: each table, its kind (ROI, masking ROI, feature, condition),
   the node that holds it (image or plate), and the step and the parameters that wrote
   it.
3. **Feature tables**, what the old explorer does: filter the rows, plot them,
   aggregate them by well, and export them.

ROI tables are for the viewer (`docs/roi-viewer.md`). The explorer lists them, with a
link to the viewer.

## What it is not

- No write of any kind. No server of its own and no state on a server.
- No viewer of napari's kind: no edit of labels, no annotation, no 3D render.
- Not a part of the app: the app links to it and serves the data that it reads.
- No reader for OME-Zarr that Fractal did not write: a missing Fractal block is an
  error with a text, not a case to handle.

## What the data must give

One thing: HTTP, with CORS for the origin of the explorer, and range requests.

Range requests are needed twice. ngio writes sharded Zarr v3, so each image and each
AnnData table is read in ranges of its shards. And a Parquet table is read by its
footer, then by the bytes of each column. A server that ignores the `Range` header
breaks both: zarrita stops with "Server ignored the Range header". Python's
`http.server` is such a server.

The range of a request can end past the end of the file, and the server answers with
the bytes up to the end, as RFC 9110 says and as nginx and S3 do. The images depend on
it: `@zarrita/storage` 0.1.4, which Viv 0.23 and `@biongff/vizarr` 1.5.0 both carry,
asks for the index of a shard past the end of the file (see "The spike in a browser"
and `docs/roi-viewer.md`). A server that sends a `Content-Length` it cannot fill breaks
every sharded image.

**The data service of main gives all of this** (read in
`packages/fractal-system-tasks/src/fractal_system_tasks/serve.py` on 2026-12-09, not
yet run against the explorer):

- `POST /api/datasets/{dataset}/files` answers
  `{"url": "http://127.0.0.1:<port>/<token>", "ome_zarr_version": "0.5"}`. The token is
  a segment of the path, not a header: the base URL is all the explorer needs, and a
  file is `<url>/<path in the dataset>`. The idea of a token in a header, in earlier
  versions of this page, is dropped.
- `byte_range` ends a range at the end of the file (`min(last, size - 1)`), answers a
  suffix range (`bytes=-n`), and answers 416 only for a range that starts past the
  end. So the suffix-range read of `@zarrita/storage` 0.1.4 works.
- CORS names only the origins that the server was given (`--origin`), and allows only
  the header `Range`. **The explorer must be served from the origin of the app** (for
  example under `/explorer/`), or the app must pass the explorer's origin when it starts
  the server. Served from another origin, every read fails with a CORS error.
- It refuses the folder `fractal` of the dataset; `fractal_dataset.json` is at the root
  and is served.
- `Cache-Control: no-store`: the Parquet footer is read again at each load. Fine.
- It ends after 15 minutes with no request. The page of the app asks for the address
  again after a failed read; the explorer, which knows nothing of the app, shows an
  error that says to open it again from the app. A better way (a message from the app
  window) is an open question.

Everything else is in the data:

| what | where |
| --- | --- |
| the nodes at the root | `fractal_dataset.json` |
| the wells of a plate, the images of a well, the labels and tables of an image | the lists of 0.5, in the attributes of each group |
| the kind of a table, its index, its label | `type`, `index_key` and `region` in the attributes of the table |
| the step, the parameters and the state of a node | the Fractal block: the key `fractal` in the attributes of each node (`docs/node.md` of the specification) |

So the tree that the app shows from its records can be rebuilt in the browser from the
data alone.

## The two kinds of table

**A table of an image.** What the tasks write today: one table for each image,
AnnData in Zarr, read with zarrita. It is the right shape for ROI tables, which are
small and belong to one image, and for the feature tables of a small dataset.

**A table of a plate.** One feature table for a whole plate, in Parquet, as a node
`<plate>/tables/<name>`. The disk side already allows a table in a plate
(`fractal-disk`: a plate holds wells and tables). A task writes it from the tables of
the images:

- It selects a plate, and the feature tables of its images as a secondary argument.
- It writes one row for each object, with the plate-location columns of the ngio
  table specification first: `row`, `column`, `path_in_well`, then `label` and the
  features. The specification also names `plate_name`, `path_in_plate`,
  `acquisition_id` and `acquisition_name`, written when they are known. The old
  explorer used the same key. It writes the table with ngio, and with
  `region: None`.
- Its provenance names the tables that it read. So the explorer can tell that a table
  of a plate is out of date: when an image table it read was written again, by its
  hash, the plate table no longer matches.

This task belongs to a task package, for example `basic-analysis-tasks`, and not to
the explorer. The explorer reads a plate table if there is one, and the tables of the
images if not.

## The check of 2026-12-09

Before this design, a check that JavaScript reads what ngio writes. ngio 1.1.6, as
the tasks of this repository use it. zarrita.js 0.7.7 and hyparquet 1.34.3, in Node,
over HTTP from a local server with range requests. Not yet in a browser.

**A table of an image**, the default backend of ngio:

- **The format.** AnnData in Zarr v3. The numeric columns are one 2D `float32`
  array, `X`, with the names of its columns in `var/_index`. The index (`label`, or
  `FieldIndex` for a ROI table) and the text and categorical columns are under `obs`.
  The attributes say `type`, `index_key` and, for a feature table, `region` (the label
  it measures).
- **The chunks.** For a table of 200,000 rows and 30 features: shards of 75,000 × 24,
  inner chunks of 25,000 × 8. So one feature is read without the others, but in groups
  of 8 columns.
- **The read.** zarrita read the feature table (one feature of 200,000 rows in about
  0.2 s, with the names of the features and the labels) and the ROI table (its six
  columns in micrometres, and the names of its regions).

**A table of a plate**, with the backend `parquet` of ngio:

- ngio writes a Zarr group with the same attributes, and `table.parquet` beside them.
  For 10^6 rows and 44 columns: 188 MB, in one row group.
- hyparquet read 3 of the 44 columns over HTTP: 4 requests (a `HEAD`, the footer of
  0.5 MB, then one range for each column chunk), 6.2 MB of the 188 MB, in 0.9 s. It
  never reads a column that it is not asked for.
- A feature table of a plate has `region: None`: it belongs to no image, and the key
  columns of each row say where the row is. Two things stand in the way today, both
  reported to ngio by the user on 2026-12-09 (one issue):
  - ngio 1.1.6, and `main` at `896b9aa`, gets it wrong on its own path for a plate
    table: `OmeZarrPlate.concatenate_image_tables_as`, then `add_table`, keeps the
    `region: ../labels/<name>` of the first image table.
  - The specification (`docs/table_specs/table_types/feature_table.md`) lists
    `region` among the fields a feature table "must include", so a plate table with
    no `region` is not valid as the specification is written.

  Until both are fixed, the task that writes a plate table sets `region` to `None`
  itself, and the explorer ignores a `region` on a table of a plate.

Checked next, in a browser: see "The spike in a browser".

## The parts

All in the browser:

```
URL ──► catalogue   (zarrita: fractal_dataset.json, the lists, the attributes, the Fractal blocks)
    ──► tables      (hyparquet for a plate table, zarrita for an image table)
          │  columns on request, never a whole table
          ▼
        engine      (Web Worker: columns as typed arrays, masks, groups)
          │
   ┌──────┼──────────────┐
   ▼      ▼              ▼
scatter, histogram,     viewer, later
heatmap (Plotly.js)     (@biongff/vizarr)
```

- **The catalogue** walks the metadata from `fractal_dataset.json` down: plates,
  wells, images, their labels and tables, and the attributes and the Fractal block of
  each. It reads only what a view needs: the list of a plate's tables does not need
  the labels of every image.
- **The table reader** has one interface, "these columns of this table", with three
  readers behind it: Parquet (hyparquet), AnnData in Zarr (zarrita) and CSV. The feature
  list of a table comes from its metadata alone: the Parquet footer, or `var/_index`
  and `obs`. A table in CSV has no such metadata and no columns to read apart: its
  file is read whole when the table opens, up to 50 MB, and a larger one is refused
  with a message that says its size and the limit (`tables/csv.js`, `CSV_LIMIT`).
  Above that size a table belongs in Parquet. The AnnData reader is our own, on zarrita 0.7.7 or later, and reads the
  nullable encodings that ngio writes (`nullable-string-array`, nullable integers: a
  group with `values` and `mask`). `@biongff/anndata-zarr` reads neither those nor the
  data type `string` of Zarr v3 (`docs/roi-viewer.md`, "Why not the ROI selector").
- **The engine** runs in a Web Worker so that the page stays responsive. It holds one
  typed array for each column that a view asked for, and nothing else. A filter is a
  mask (`Uint8Array`). An aggregation by well is a group id for each row from `row`
  and `column`, and one pass over the column. A column that no view uses any more is
  dropped.
- **The plots** draw what the engine gives, with Plotly.js: the scatter plot
  (`scattergl`, WebGL), the histogram, the heatmap of the plate and a 2D histogram.
  Plotly brings axes, legends, hover, zoom and the box and lasso selection, which is
  the polygon filter. It sits behind a small interface in `src/lib/plots`, so that
  another library, or plots of our own, can replace it later. A custom bundle of the
  four traces is 1.5 MB (0.51 MB gzipped). See "Plotly in the spike" for what it costs
  at 10^6 points, and what the explorer does about it.
- **Linked views.** A selection in one plot (a lasso, a range of the histogram, a well
  of the heatmap) is a filter or a highlight in the engine, and every plot redraws from
  the engine. So plots stay in step because they share one state, not because the
  library links them. Plotly's selection events and `selectedpoints` are enough for
  that.
- **The viewer**, later: see below.

### Filters, as in the old explorer

The three kinds of the old explorer, each a small document applied in order: a range
or a set of values of a column, a range in a histogram, and a polygon in a scatter plot
of two features. A filter on a column loads that column, and no other.

Since filters are documents, a view of the explorer fits in the URL: data URL, table,
filters and plots. It can also be downloaded as a file. That is how a view is saved and
shared, with no server.

The condition table of a plate is joined on `(row, column, path_in_well)`, so that a colour or
an axis can be a condition. The export is the filtered rows of the columns that the
user picks, in CSV or Parquet.

## The viewer, later

Built on 2026-12-09: see "The viewer and the tree, as built". The plan was: it is the component `Vizarr` of
`@biongff/vizarr`, as in `docs/roi-viewer.md`: a click on a point of the scatter plot
opens its image, and the label of the row marks its object, through the
`additionalLayers` and the camera of the component. The old explorer drew a PNG of the
object on its server for this.

A correction of an earlier version of this page, which said that vizarr draws no
overlay and has no way for a host page to move its camera. The vizarr of hms-dbmi has
`createViewer` with `setViewState`; the vizarr of BioNGFF, where the development goes
on, has a React component with `additionalLayers`, `viewState`, `onViewStateChange` and
`onPluginClick`. The spike below drew the regions on Viv directly; that remains the way
back if vizarr does not work as a library.

deck.gl comes in with the viewer only, as a dependency of `@biongff/vizarr` (~9.0 for
1.5.0). The plots do not use it, so the explorer has no second copy of deck.gl to keep
in step.

## The versions

0.5 only. (OME-Zarr 0.4 and 0.5 with no Fractal part: the explorer of plain OME-Zarr,
`docs/explorer-v2.md`, the same core with another catalogue.) Two parts of the
explorer know the version, and nothing else does:

- **The catalogue**: how a node lists the nodes it holds. In 0.5, the lists of
  OME-Zarr and `fractal_dataset.json` at the root. In 1.x, the `collection.json` of
  each collection.
- **The viewer**, later: the multiscale metadata, which vizarr reads.

The table reader does not depend on the OME-Zarr version, only on the table backend.
The catalogue gives the rest of the page one shape, the node records of the
specification (`NodeRecord`: path, type, name, Fractal trait, parent, provenance). So
0.6 and 1.x need a second reader of the lists, and nothing above it changes.

## With the app

- The app starts the data service of a dataset (`POST /api/datasets/{dataset}/files`)
  and gets its base URL, `http://127.0.0.1:<port>/<token>`.
- The dataset pane gets a link: `<explorer>/#source=<base URL>&node=<path>`. The base
  URL holds the token, so it goes in the fragment, which the browser never sends to the
  server of the explorer. The rest of the state of a view follows in the same fragment.
- The app serves the static files of the explorer under `/explorer/`. That is the
  origin that the data service already names, and no second process. The same build
  can go on any static host, as vizarr's is on GitHub Pages, if its base path is a
  parameter of the build; then the data service needs that origin too.

The rule of the two sides holds without a test: the explorer has no Python, and the
app imports nothing of it.

## The package

```
packages/fractal-explorer/
  package.json            react, zarrita, hyparquet, plotly.js (a custom bundle)
  src/lib/catalogue/      0.5: fractal_dataset.json, the lists, the Fractal blocks
  src/lib/tables/         one interface; parquet.js, anndata.js, csv.js
  src/lib/engine/         the worker: columns, masks, groups, filters
  src/lib/plots/          one interface; Plotly: scatter, histogram, heatmap, density
  src/routes/             one page; the state of a view is in its URL
  tests/                  Playwright, on fixtures written by the real tasks
```

A pixi environment `explorer` with Node only. The fixtures come from the environment
`tasks`: a small plate written by the example tasks, with image tables and one plate
table, served in the tests by a static server with range requests.

## The spike in a browser, 2026-12-09

Headless Chromium (software WebGL), a page of Vite, a static server with CORS and range
requests on another port. The fixture is a plate of OME-Zarr 0.5 written by ngio 1.1.6:
two wells, one with sharded arrays (shards of 1024 × 1024, chunks of 256 × 256) and one
without, each image 1024 × 1024 with a pixel of 0.65 µm and four bright objects at
known places, a label, the masking ROI table that ngio builds from the label, a feature
table, and a feature table of the plate in Parquet with 10^6 rows and 44 columns.

**The viewer: yes.** (Now the way back of `docs/roi-viewer.md`.) Viv 0.23 (`loadOmeZarr`, `MultiscaleImageLayer`) with deck.gl 9.4
draws the image of both wells. A deck.gl `PolygonLayer` draws the regions of the ROI
table, read with zarrita, through the scale of level 0. On each region the pixel of its
edge is red, inside is the object and outside is the background, in both wells, with
the whole image in view and with the camera moved to one region. Ready in 1.3 to 2 s.

What the spike found on the way:

- **Viv 0.23 reads OME-Zarr 0.5**: it takes `multiscales` under the key `ome`.
- **Viv 0.23 bundles zarrita 0.5.4**, whose fetch store reads the index of a shard
  from `length - suffix` to `length - suffix + length`, past the end of the file, after
  a `HEAD` for the length. It works on a server that ends the range at the end of the
  file, as a server must (see "What the data must give"); on one that does not, a
  sharded image draws nothing and no error is shown. A report for after the proof of
  concept; the explorer can also give Viv arrays that its own zarrita opened.
- **The selection of the image layer** must come from the axes: index 0 on each axis
  that is not `y` or `x`. A fixed `{c: 0}` fails on an image with no `c` with "Invalid
  indexer key: c", and draws nothing.
- zarrita asks for `.zattrs` and `.zgroup` first, Zarr v2, and gets 404s before
  `zarr.json`. Harmless; `zarr.open.v3` avoids them, since the explorer reads 0.5 only.
- ngio's masking ROI table has the index `label` and the attributes `type:
  masking_roi_table` and `region: ../labels/nuclei`, which is right for a table of an
  image. Its regions are in micrometres from the origin of the image: x and y over the
  pixel size give the pixels of level 0. A translation in the coordinate
  transformations was not tested.

**The plate table: yes.** In a Web Worker, hyparquet read 4 of the 44 columns of the
Parquet table of 10^6 rows (`row`, `column`, two features), as typed arrays, from the
chunks of each column. Then a polygon filter on the two features, the mean of a feature
by well over 384 wells, and a deck.gl `ScatterplotLayer` of the 10^6 points, coloured by
the filter. In milliseconds, two runs:

| step | cold | again |
| --- | ---: | ---: |
| footer (0.5 MB) | 228 | 204 |
| 4 columns (10.8 MB read) | 180 | 278 |
| polygon filter | 44 | 46 |
| mean by well | 10 | 16 |
| the worker, in all | 495 | 586 |
| first draw of 10^6 points | 158 | 133 |

So a view of a plate table of 10^6 rows is about 0.7 s, and the steps after the load,
which a user repeats, are under 0.1 s. deck.gl draws no axes: the scatter plot would
need axes, ticks and a lasso of our own. That is why the plots use Plotly (below).

### Plotly in the spike

The same worker and table, then Plotly.js 4.3.1 (`plotly.js-dist-min`) in the same
headless Chromium with software WebGL. The kept and the filtered-out points are two
`scattergl` traces. "Redraw" is `Plotly.react` with new arrays for both traces, which
is what a change of filter does. "Lasso" is from the release of the mouse to the event
`plotly_selected`. In milliseconds, one run each:

| points | first draw | redraw | lasso | histogram | 2D histogram 200 × 200 | heatmap 16 × 24 |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 10^5 | 642 | 233 | 24 | 49 | 131 | 40 |
| 3 × 10^5 | 1195 | 751 | 62 | 89 | 172 | 60 |
| 10^6 | 2260 | 1843 | 153 | 208 | 438 | 53 |

- At 10^6 points, Plotly draws in about 2 s where deck.gl took 0.15 s, and a change of
  filter costs about 2 s. The lasso is fast. Software WebGL is slow, so a laptop GPU
  should do better. Both ran on the same software renderer, so the comparison holds
  even if the absolute times do not.
- One trace with a colour for each point (a colour array and a colour scale) did not
  finish its first draw of 10^6 points within 5 minutes. Kept and filtered-out are
  therefore two traces, and a colour by condition is one trace per condition.
- Hover works at 10^6 points (the screenshot shows a label), but its delay was not
  measured.

So the scatter plot draws at most about 3 × 10^5 points as points, which keeps a
redraw under a second. Above that it shows a 2D histogram of the kept rows, which the
worker bins (or Plotly's `histogram2d`, 0.44 s at 10^6), and turns back to points once
filters bring the count down. A random sample of the points is the other choice; the
density is the default because it hides nothing. If that limit is a problem in use,
the scatter plot alone can go to deck.gl or regl-scatterplot behind the same
interface.

Not tested here: vizarr (see `docs/roi-viewer.md`), a real plate, a 3D image, labels
drawn as an overlay, and a plate table of 10^7 rows.

## Phases

0. **Spike.** Done on 2026-12-09: see "The spike in a browser".
1. **Tables that a tool reads**, shared with the ROI viewer. On main, the real tasks
   already write ngio tables: `cellvoyager-converter` writes the ROI tables of each
   image through ngio's writer, and `basic-analysis-tasks` `measure_features` writes an
   ngio `FeatureTable` (`area`, `centroid_*`, `intensity_mean/max/min`) with
   `reference_label`. The example tasks still write tables in a format of their own, so
   the demo story has nothing to show. Either the example tasks move to ngio, or the
   fixtures come from `threshold_segmentation` + `measure_features` on the demo plate.
   Done when: the fixture of the explorer is written by the real tasks.
   **Built on 2026-12-09** (see "Phases 1 and 5, as built"): the example tasks stay as
   they are; the fixture is the demo plate segmented and measured by
   `basic-analysis-tasks`, through a real app.
2. **The data service.** Done on main (above). What is left for the explorer: its
   origin (served by the app, or passed with `--origin`), and one test that reads a
   Parquet table and a sharded image through the real server.
3. **Mocks of the UI.** Done on 2026-12-09: the design canvas "Fractal explorer — UI
   mocks" (https://claude.ai/artifact/NyaMRpa95G9FiGF7bLk7u1), copied in
   `docs/explorer-mocks/`: the dataset tree, the table catalogue of a plate, and the
   explorer (filters, scatter, histogram, plate heatmap, by-condition table, export,
   share link).
4. **The skeleton and the catalogue.** The package, the environment, the page that
   opens a URL and lists the plates, the images and the tables, with the step of each
   table, and a link to the ROI viewer for each ROI table. Done when: it lists the tables
   of the demo and of the real plate.
   **Built on 2026-12-09** (see "Phase 4, as built"): it lists the tables of the spike
   fixture and of the demo, in Chrome. **Checked on the real plate on 2026-12-09**
   (`tests/real.spec.js`, see "Conditions, as built").
5. **The plate table.** A task that writes one Parquet feature table for a plate from
   the tables of its images, with the key columns, in `basic-analysis-tasks`. Done
   when: the real plate gets one, a second run writes nothing, and a new run of the
   measurement makes it run again.
   **Built on 2026-12-09** (see "Phases 1 and 5, as built"): `plate_table` in
   `basic-analysis-tasks`. The real plate gets one (`tests/real.spec.js`); that a second
   run writes nothing and a new segmentation runs it again is checked on the demo plate
   through a real app (`tests/tasks.spec.js`), not on the real plate.
6. **Feature tables, at the level of the old explorer.** The engine, the three filters,
   scatter (points up to about 3 × 10^5, density above), histogram, heatmap of the plate,
   export, the view in the URL. On a plate
   table, and on the image tables when there is none. Done when: the real plate gives a
   heatmap of `area` by well equal to the one that polars computes from the same table
   in a test.
   **Built on 2026-12-09 on the spike fixture** (see "Phase 6, as built"): the heatmap
   of `feat_0` by well equals what polars computes, for the mean, the median and the
   count, with and with no filter. And on the plate of the real tasks (phase 1): the
   heatmap of `area` by well equals polars, from the plate table and from the 24 image
   tables. **And on the real plate on 2026-12-09**: the heatmap of `area` by well equals
   polars for the mean, the median and the count, from the plate table and from the
   image tables (`tests/real.spec.js`).
7. **Later**: the viewer in the explorer, and a click from a point to its object, and
   the dataset tree (**built on 2026-12-09**, see "The viewer and the tree, as built");
   a plate table that is out of date (**built on 2026-12-09**, see "A plate table that
   is out of date"); 0.6 and 1.x; a table in parts; consolidated metadata for large
   plates.

Phase 5 can run beside phases 3 and 4.

## Phase 4, as built (2026-12-09)

`packages/fractal-explorer`: React 19 and Vite 8 to static files, 74 kB gzipped. The
pixi environment `explorer` has Node only; `explorer-fixtures` (ngio 1.1.6, pyarrow,
fractal-spec, fractal-hash) writes the spike fixture. Tasks: `explorer-build`,
`explorer-dev`, `explorer-unit`, `explorer-test` (spike), `explorer-test-demo` (demo,
with the environments `app` and `tasks`). CI runs the three in the job `explorer`.

- **The catalogue** (`src/lib/catalogue/v05.js`) reads JSON only: no zarrita and no
  hyparquet yet; they come with the table reader in phase 6. 18 documents for the
  spike, 47 for the demo (8 images), at most 8 requests at once.
- **"The step" of a table is its task and parameters**, from the provenance of its
  Fractal block. The specification stores no step id on disk (docs/node.md: "No record
  and no document stores the step of a node").
- **The lists**: the labels of an image are in `labels/zarr.json` under
  `attributes.ome.labels`; the tables of a node in `tables/zarr.json` under
  `attributes.tables`, not under `ome`. A node with no `tables` group has no table.
- **The spike fixture as a Fractal dataset**: `tests/fixtures/make_spike_fixture.py` is
  the spike's script plus `fractal_dataset.json` and a Fractal block on each node, built
  with the models of the specification and fractal-hash (made-up jobs of a task package
  `spike-tasks`). ngio wrote no `region` on the plate table here: the wrong region comes
  only from its path through `concatenate_image_tables_as`.
- **The demo** has tables of the example tasks (`table: {version: "example-1"}`), on the
  images (`nuclei`) and on the wells (`well`). They are listed as "not an ngio table",
  with their task, and do not open. The example tasks stay so (decided in phase 1).
- **The ROI viewer link** is `<VITE_ROI_VIEWER_URL>#source=…&image=…&table=…`, as
  `docs/roi-viewer.md` names it; with no `VITE_ROI_VIEWER_URL` at build time, no link.
  The tests build with `/roi-viewer/`.
- **The tests** serve the data with `tests/serve.mjs` (ranges as RFC 9110 says, CORS,
  and a list of the requests it saw) on port 8417, not the real data service: it names
  only the origin of the app, and serving the explorer under `/explorer/` of the app is
  not built yet. The test through the real server is still phase 2's.

## Phase 6, as built (2026-12-09)

On the spike fixture, in Chrome: `tests/explore.spec.js`, run by `explorer-test`.

- **The table reader** (`src/lib/tables/`): `openTable({source, tables})` then
  `read(names)`. A column is a typed array of floats (NaN for missing) or a dictionary
  of text (`codes` and `labels`). Parquet goes through hyparquet; AnnData through our
  reader on zarrita; CSV through our reader, the file read whole (up to 50 MB). Image tables of one name are read 8 at a time and joined, with
  `row`, `column` and `path_in_well` from the place of each image.
- **What ngio writes in AnnData**, found on the way: `X` is float64 here; the index
  `obs/label` is a `nullable-string-array` even for an integer index (the explorer
  makes it a number when `index_type` is `int`).
- **The engine** (`src/lib/engine/`): pure functions in `core.js` (tested with node),
  a worker that holds only the columns of the current view and drops the others.
  Filters are `range`, `values` (with `exclude`, and a column `well` made from `row` and
  `column`) and `polygon`. The plate is the smallest standard plate (96, 384, 1536)
  that holds every well of the table, not the plate metadata: the spike's plate lists 2
  wells, its plate table covers 384.
- **On 10^6 rows**: the view opens in about 0.9 s and reads 10.8 MB of 188 MB (the
  footer and 4 columns); in the worker, load about 100 ms, filters about 30 ms, scatter
  about 30 ms, plate 5 ms.
- **The scatter**: points when the kept rows are at most 3 × 10^5; the filtered-out
  rows are drawn only when all rows fit, else the note says they are not drawn. Above,
  a 200 × 200 density binned in the worker, drawn as a heatmap, with four invisible
  points so that the lasso still works.
- **Plotly**: `plotly.js/lib/core` with `scattergl`, `bar` and `heatmap`, 520 kB
  gzipped, in a chunk that loads with the first table (the catalogue page is 75 kB).
  Its source needs `global` defined (`vite.config.js`).
- **The view in the URL**: `&table=<path or images:<name>>&view=<JSON>`, with the
  plots, the filters and the selected well. A change of the view replaces the entry of
  the history; opening a node or a table adds one.
- **Not built then**: the conditions, built since (see "Conditions, as built"). The
  `nullable-boolean` and categorical columns of AnnData are read but still untested on
  real data: the conditions came in CSV.
- **The tests** serve the built page with `tests/serve.mjs` too, not `vite preview`,
  which refuses a second preview of the same project. `EXPLORER_PAGE_PORT` and
  `EXPLORER_DATA_PORT` move the two ports.

## Phases 1 and 5, as built (2026-12-09)

- **`plate_table`** (`basic-analysis-tasks`): primary the plate (writable), secondary
  `tables`, many, the feature tables of its images; output `tables/{table_name}` in
  the plate. It reads each table with ngio, adds `row`, `column` (an integer) and
  `path_in_well` from the path of the table, joins them, and writes a `FeatureTable` in
  Parquet with no `region`. ngio writes the index, `label`, as the first column, then
  the key columns and the features. It refuses a table that is not a feature table or
  not of an image of the plate, and warns when the columns differ. Its provenance
  names each table it read. Tests in `tests/test_tasks.py`.
- **In a workflow** the secondary is
  `{"tables": {"related": [{"type": "descendant_of", "from": [{"step": "measure", "output": "table"}]}]}}`
  and the primary the plate of the scan, as in `tests/app.js` (`analysisWorkflow`).
- **The fixture of the real tasks** (`tests/tasks.setup.js`): a real app on
  `tests/data/tasks-home` makes the demo plate (3 rows × 4 columns, 2 fields: 24
  images), registers `basic-analysis-tasks`, and runs convert (example tasks), then
  `threshold_segmentation`, `measure_features` and `plate_table`: about 50 s, written
  once and kept. 122 objects. polars computes `area` by well from it, as for the spike.
- **The tests** (`tests/tasks.spec.js`, `explorer-test-tasks`, in CI): the catalogue
  lists the plate table and the image tables with their tasks; the heatmap of `area` by
  well equals polars for the mean, the median and the count, with and with no filter,
  from the plate table and from the image tables; and the done check of phase 5 on a
  second app (`rerun-home`, 2 images): the first run makes the plate table, a second
  run runs no job, and a new `min_size` of the segmentation runs the segmentation, the
  measurement and the plate table again. The run record counts the jobs of each step
  (`counts[].done`).
- **The demo plate fills 12 wells of a 96-well plate**: the heatmap draws a count of 0
  in the other wells, which polars does not list.

## A plate table that is out of date (built 2026-12-09)

A table made from other tables records each of them in its provenance with the hash of
its node when it was read (`provenance.secondary.tables: [{node, path}]`), and each table
carries its own hash (`fractal.hash`). The catalogue has read both, so the check costs
no request (`src/lib/catalogue/fresh.js`):

- **changed**: a table it read has another hash now; **gone**: a table it read is not
  there; **added**: a table of the same name under the same node that it did not read.
  Only inputs that are tables count, not the plate.
- The catalogue shows "up to date" or "out of date" on the row of such a table, and the
  reason on each table. The explorer opens an out-of-date table, says so, and offers the
  image tables of the same name.
- **Checked on real hashes**: the plate table of `basic-analysis-tasks` and the well
  tables of the example tasks are "up to date" on fixtures that a real app wrote. The
  out-of-date case is a test that changes one hash with `page.route`: through the app,
  the engine writes the plate table again in the run that wrote an image table again,
  so a plate table is out of date only after a run that stopped or failed between the
  two, or after a change outside the app.

## Conditions, as built (2026-12-09)

Decided with the user: the condition table comes from the compute part of a converter.

- **Who writes it.** `ome-zarr-converters-tools` already writes one in each image when
  the image has attributes: `condition_table`, ngio type `condition_table`, backend
  **CSV**, one line (more when a well has several values of a condition), no key
  columns: the image is the place. The CellVoyager parser of `fractal_uzh_converters`
  makes the attributes from a CSV of the wells (`row`, `column` or `col`, optionally
  `acquisition`, then the conditions). `convert_cellvoyager_init` takes that CSV as
  `condition_table_path`; each unit holds its path, size and time of change, so a new
  CSV converts the images again, and a plate with no CSV keeps the hashes it had.
  `convert_cellvoyager_compute` already makes each table that the writer wrote a node.
- **The explorer** reads CSV (`src/lib/tables/csv.js`) and joins the conditions on a
  feature table as text columns (`src/lib/tables/conditions.js`): the condition tables
  of the images are read when the table opens; the place of each row is computed once,
  from `row`, `column` and `path_in_well`; each condition is then a lookup for each
  place. Several values of one image are one text (`drug A, drug B`), and the page says
  so. A row of an image with no condition table is `(none)`. A condition with the name
  of a column of the table is `<name> (condition)`.
- **The page**: a card "By condition" (the statistic of the plate for each value, after
  the filters; a click on a value adds a set filter on it); a colour of the scatter by a
  condition, with a legend, in points mode only, up to 8 values: the categorical
  palette of the dataviz reference, validated for colour blindness on white; a colour
  follows its value among all the values, so a filter does not paint the others again;
  the selected well is then a dark ring. `by` and `color` are in the view, only for a
  table with conditions, so the links of other tables do not change.
- **Checked**: on the spike fixture (A/01 DMSO; A/02 two drugs in one image), the table
  by condition equals polars for the mean, the median and the count after a filter; the
  colours, the legend and the click filter. On the real plate (`tests/real.spec.js`,
  `explorer-test-real`, local only): a real app converts the acquisition with a CSV of
  the conditions, segments, measures and writes the plate table; the plate table is up
  to date, and the heatmap of `area` and the table by drug equal polars, from the plate
  table and from the image tables. On `hcs_2w1p3c9z1t_SequentialChannels`: 175 objects,
  C/02 DMSO (106), C/03 drug A (69).
- **The tests start their own app on a free port**, and fail if it stops before it is
  ready (`tests/app.js`). With a fixed port, a run once found the app of another session
  on it and sent it its requests: a dataset was created there, then forgotten again.

## In the Fractal app, as built (2026-12-09)

- **Served by the app** under `/explorer/`, from `packages/fractal-explorer/dist` or the
  folder that `FRACTAL_LITE_EXPLORER` names (`api.py`, `explorer_folder`). The build
  needs no other base: its base is `./`. Each address under `/explorer/` is the page,
  but a missing file under `assets/` is a 404, never the page; with no build, a 404
  that says `pixi run -e explorer explorer-build`. On the origin of the app, the data
  service answers the explorer.
- **Opened from the app**: the record of a plate, a well or an image has "Explore
  tables", a link to `/explorer/#app=<dataset>&node=<path>`, in a window of its own
  (`fractal-explorer`), as "Open in vizarr" (`ui/src/lib/viewer/window.js`). The
  records of the app do not say which tables are feature tables, so the link opens the
  catalogue of the node, where only feature tables have "Explore".
- **The address of the files is never in the link.** With `#app=`, the page asks the
  app (`src/lib/app.js`, the only module that knows its API): the token from
  `/api/session`, then `POST /api/datasets/<name>/files`; a refused token is asked for
  again once. A request every 4 minutes, and one when the window is seen again, keeps
  the data service alive; when it does not answer, or the catalogue cannot be read,
  the page asks the app again (once in a row) and reads at the new address. The view
  stays: it is in the link. So a Share link in the app opens after the data service, or
  the app, started again.
- **A ROI table** links to the vizarr window of the app on its image
  (`/view/<dataset>?node=<image>&table=<name>`, in the window `fractal-viewer`), which
  draws its regions since PR #3; outside the app, to the ROI viewer page when the build
  names one.
- **Checked** (`tests/tasks.spec.js`, a real app): a plate table of
  `basic-analysis-tasks`; "Explore tables" on the plate opens the explorer; it reads
  from the real data service (another origin, with a token) and draws the heatmap; its
  address holds `app=` and no `source=`. The data service is stopped
  (`DELETE /api/datasets/<name>/files`): the explorer asks again, reads at a second
  address, and shows the same view. The vizarr link is checked by a unit test only: the
  fixture of the test has no ROI table.

## The viewer and the tree, as built (2026-12-09)

Asked for by the user after the app integration, with the package README and the end
of the spike folder (its ngio reproduction moved to
`packages/fractal-explorer/tests/fixtures/ngio-plate-table-region/`).

- **React 18.3, not 19**: `@biongff/vizarr` 1.5.0 asks for React ^18.2; the app and the
  ROI viewer are on 18.3 too. The explorer used nothing of 19.
- **A click on a point** (points mode: up to about 3 × 10^5 kept rows) sets `object`,
  the row in the table, in the view: a Share link opens the object again. Each part of
  the scatter carries the row of each point (`index`), kept beside the Plotly traces so
  that Plotly does not compare it on each draw. The object is not part of the question
  to the engine: a click draws no plot again. In density mode the card says to filter
  first. A new table empties the view, and so the object.
- **From a row to its object** (`src/lib/locate.js`, unit tests): the image is the
  image of the table, or the well of `row` and `column` and the `path_in_well` of the
  row (the column of a plate table is a number, the folder `"03"`). The label is the
  `region` of the image table; a plate table has none, so it is the region of the image
  tables that its provenance names. The box is the row of the label in a masking ROI
  table of that label in the image (the spike); else `centroid_x`, `centroid_y` (in
  micrometres, as `measure_features` writes them with a spacing) and a circle of
  `area`, or a ball of that volume with `centroid_z` (the real plate); else the whole
  image. The camera shows 3 times the box, at least 40 µm. In an image with z, the
  viewer goes to the plane of the object: `round(centroid_z / size)` for a centroid
  (skimage puts plane k at k × size), the plane of the middle for a ROI box (edge to
  edge).
- **The viewer** (`src/components/Viewer.jsx`) is loaded on the first click: vizarr,
  Material UI and deck.gl are 2 MB, in their own chunk. It follows the vizarr window of
  the app: the camera through `viewState` once vizarr has fitted the image, the box as
  a deck.gl `PolygonLayer` through `additionalLayers` (with the app's fix for the two
  copies of deck.gl, copied to `src/lib/viewer/deck.js`: keep the two in step), the
  label on by a click on its switch in vizarr's menu. The object is in a panel that
  floats over the page (`src/components/Floating.jsx`, chosen by the user over a
  column beside the scatter and a window of its own): fixed to the window, so it stays
  in sight while the page scrolls; its title bar moves it, its corner sizes it, a
  button folds it to its title bar (vizarr stays loaded), and its place, size and fold
  are kept in the browser. It opens at the bottom right, 600 × 560. In it, the viewer
  closes vizarr's panel ("Collapse spatial controls"; its `>` opens it again), so the
  image has the whole canvas and the object is in its middle.
- **The tree** (`src/lib/tree.js`, `src/components/DatasetTree.jsx`) is a tab beside
  the list of tables, after the mock "0 · Dataset tree": a search (a node that matches
  and the nodes above it), filters by kind (a hidden kind moves its children up), and
  the record of the chosen node (its task, parameters, run and hash from its Fractal
  block, what it holds, the block itself). Actions: "Its tables" on a plate, a well or
  an image (opens that node); "Show the image" on an image and "Show over its image" on
  a label (the same viewer, no object); "Explore" on a feature table; the ROI link on
  a ROI table of an image. `tree=<path>` in the address is the chosen node. It is built
  from the catalogue that the page has already read; the block of a label, which the
  catalogue does not read, is read when the label is chosen. Not done from the mock:
  wells in pages of 24 for very large plates.
- **Checked**: unit tests of `locate.js` and `tree.js`; `tests/viewer.spec.js` and
  `tests/tree.spec.js` on the spike (a click on a point, the box of the masking ROI
  table, the camera on it, the link reopens it; the joined image tables; the tree, its
  search, its filters, a label over its image, Explore from a table); in the app
  (`tests/tasks.spec.js`), a point opens its object through the real data service, its
  box from the centroid. On the real plate by hand: a 3D image, the plane of the object.

## Open questions

- **The parts of a large table.** One Parquet file is enough for the prototype. A
  table in parts (row groups of a set size, or one file for each well) is the later
  answer for very large plates, and changes only the Parquet reader.
- **The end of the data service.** Answered on 2026-12-09: the explorer asks the app
  again (see "In the Fractal app, as built").
- **A plate of 384 image tables with no plate table.** 384 reads, each of a few
  requests. The mock shows a warning; a limit on parallel requests is needed.
