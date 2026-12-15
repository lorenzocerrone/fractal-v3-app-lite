# The viewer

## napari, from the desktop of the application

In the dataset pane of a project, a plate, a well, an image or a label with data has
the button "Open in napari". The page sends `POST /api/datasets/{dataset}/view` with the path
of the node. The application checks that the node is a record of the dataset, of a
type that napari reads, and asks its desktop (`fractal_app_lite/desktop.py`) to
open it. The desktop starts

```
napari --plugin napari-ome-zarr <folder of the dataset>/<path of the node>
```

from the environment `viewer` (`pixi install -e viewer`: napari 0.10 and
`napari-ome-zarr` 0.11), or from `FRACTAL_LITE_VIEWER_BIN`. It does not wait:
napari is a process of its own, in its own session, and what it prints goes to
`viewer.log` in the work folder of the dataset. A path that is not in its normal form
is refused by the desktop as well. napari is no job, and the runner does not
start it: the runner runs jobs only, and the server shares it (`docs/roadmap.md`,
phase 4, item 3).

The application opens no file of the dataset: it passes a path. So the rule of the
two sides holds, and the viewer works only where the runner and the dataset are on
the machine of the user, which is the case of the local runner.

## In a window of the browser: vizarr

Beside "Open in napari", the record of a plate, a well, an image or a label with data
has the button "Open in vizarr". It opens a small window of the browser, with
[vizarr](https://github.com/BioNGFF/vizarr) on that node:

- **An image**: its channels in their colours, with a range for each, a slider for z
  and for time, and pan and zoom that read the pyramid tile by tile. The names of its
  labels are in the menu, and each one goes over the image with its own opacity.
- **A label** opens the image that it is of, with that label on from the start: each
  object in a colour, over the pixels.
- **A plate**: its wells in one picture, by row and column. A click on a well goes
  into it, in the same window. **A well**: its images.
- **A table of an image** opens the image, with the regions of the table over it when
  it is a ROI table of ngio (the task `segment` of the example tasks writes one for
  each label, `<label>_ROI_table`): a red box for each region, and their list beside
  the image. A click on a region in the list moves the camera to it; a click on a
  region in the image chooses it in the list. The region and the camera stay in the
  address of the window, so a reload keeps the view. A table that is no ROI table:
  the window says so. A table of a well or a plate has no button. See "The regions of
  a ROI table" below, and `docs/roi-viewer.md`.

The window has a name, so the next node opens in the same window, and a click with
a key of the browser (a new tab) stays a plain link. Nothing of the viewer is in the
dataset pane: the pane keeps its room for the tree and the record.

### The window

The address of the window is a page of the application, with no top bar:

```
/view/<project>?node=<path of the node>[&labels=<name of a label>]
```

It has one line above the picture, with the path of what vizarr shows and "load
again", and vizarr below it. The page is Svelte, as the rest of the application
(`ui/src/routes/view/[name]/+page.svelte`). It asks the application where the files
are (next part), and then loads a small part in React
(`ui/src/lib/viewer/vizarr/mount.jsx`), which shows the component `Vizarr` of the npm
package `@biongff/vizarr` on the address of the node. So vizarr is in a page of the
application, with the origin of the application, which is the one origin that the
server of the files answers.

React, Material UI and deck.gl load with that part, and so in the window only: no
other page of the application asks for them, and a test holds that.

### Who serves the pixels

The application opens no file of a dataset, so it cannot give the chunks of an array
to a page. A program on the side of the disk does:

```
fractal-system-task serve <dataset folder> <state file> --origin <origin of the app>
```

It is a read-only HTTP server of the files of one dataset, with the standard library
only. It listens on 127.0.0.1, on a port that the system chooses, and answers
`GET` and `HEAD` for `/<token>/<path>`, where the path is in its normal form, is a
file inside the dataset with no symbolic link on the way, and is not in the folder
`fractal`. Each other request is 404. It answers a range of bytes. It names an
origin in its answer only when it was given that origin, so a page of another site
cannot read an answer. It ends after 15 minutes with no request, or when the process
that started it is gone. Its port and its token go to a file that only the user reads.

The data service of the application starts it (`LocalFiles.address` in
`fractal_app_lite/files.py`), one for a dataset, and finds it again for the
next question. The window asks the application:

```
POST   /api/datasets/{dataset}/files  {"path": "plate.zarr/A/1/0"}
       →  {"url": "http://127.0.0.1:<port>/<token>", "path": …, "type": "image",
           "node": "http://127.0.0.1:<port>/<token>/plate.zarr/A/1/0"}
DELETE /api/datasets/{dataset}/files       ends it
```

The application passes the origin of the request, which its guard checked. It
refuses a path that is no node of the dataset, and a node that a viewer does not
read (a table). While the window is open it sends one small request to the file
server every four minutes, so the server stays. When that request fails, after a
sleep of the machine or a new start of the application, the window asks for the
address again and loads the viewer again; "load again" does the same by hand. No
page ends the server: it ends by itself, and with the removal of the project.

A range of bytes that goes past the end of a file is answered up to the end. vizarr
reads the index of a shard that way: its `@zarrita/storage` 0.1.4 asks for
`bytes=17326-34719` of a file of 17394 bytes, and gets `17326-17393`. So a sharded
image draws; a test holds it. A server that answers such a range with an error, or
with a length that it cannot fill, shows no sharded image in vizarr.

### How vizarr comes: the npm package of BioNGFF

`@biongff/vizarr` 1.5.0, from npm, with the packages that it asks of its page: React
18, Material UI 7 and emotion. `ui/package.json` names the version exactly. There is
no build of vizarr here, and nothing of it in this repository.

**Why not the vizarr of hms-dbmi.** It is where vizarr started, and npm has only
its 0.3.0 of 2021, which reads Zarr v2. The first form of this window built its
source at one commit, with a patch of four parts. The development of vizarr goes on
at [BioNGFF](https://github.com/BioNGFF/vizarr), which publishes each version on npm
and gives a page that uses it the points to add to it (below). So the build, its
task `build-vizarr` and the patch are gone.

**What the patch did, on the package of BioNGFF.** Each part was checked again, on
the demo plate and on a CellVoyager plate, in Chrome:

| part of the patch | with `@biongff/vizarr` 1.5.0 |
| --- | --- |
| The labels of an OME-Zarr 0.5 image are found. | Works: the menu lists them. |
| A label draws in Chrome (issue 292 of hms-dbmi: two kinds of sampler). | Works: the package holds the same change. |
| A label is drawn with its opacity. | Works: the package uses deck.gl 9.0, where the fault is not. |
| `show_labels` in the address turns a label on. | Not there: a label starts off, and `Vizarr` has no word to start with one on. |

What is left of the patch is the last row, and the window does it itself. The box
of the menu that turns a label on has a text that names the label ("Toggle label
nuclei"). The window waits for that box and clicks it, one time. When vizarr lists
no such label in 8 seconds, the line of the window says so. A later vizarr that
names the box in another way breaks this, and `ui/tests/viewer.spec.js` then fails.
Nothing of this was sent to BioNGFF.

**What the install brings.** vizarr is one file of 2 MB that holds deck.gl, viv,
zarrita and the rest. Its only imports are React, Material UI and emotion. npm still
installs each package that vizarr names as a dependency, also the whole of deck.gl
with its parts for maps: `node_modules` is 850 MB in 537 packages, where it was 64 MB
in 79. No page loads them. One of those dependencies, `zod-ome-ngff`, is named as a branch on
GitHub; `ui/package.json` takes the same version from npm (`overrides`), so an
install asks nothing of GitHub.

**The size.** The page of a project loads 0.26 MB of scripts. The window loads
2.9 MB more: one file of 2.2 MB (vizarr, React, Material UI), and the codec that the
arrays need (zstd 0.73 MB, or blosc 0.6 MB). The application does not compress what
it serves; with gzip the 2.9 MB would be 0.83 MB.

### Where the window adds to vizarr

For the regions of a ROI table (`vizarr/regions.jsx`, below), and for each later thing
that draws over an image. The window has one place for
them, and the setup around it stays as it is.

**The place** is the list in `ui/src/lib/viewer/vizarr/plugins.js`. A plugin is a
React hook: the window calls it on each render with what it knows, and gives what
it answers to `Vizarr`.

| the plugin gets | |
| --- | --- |
| `dataset`, `node` | the project, and the path of the node that the window opened |
| `source`, `files` | the address of the node, and of the dataset, on the server of the files: a table beside the image is `${files}/<path of the table>` |
| `query` | the query of the address of the window, for a word of its own (`table=`, `roi=`) |
| `info` | what vizarr says of itself: the source on the screen, the bounds of the image, z and t, the size of the viewer, whether it loads |
| `view`, `setView(view)` | the camera `{ target: [x, y], zoom }` as vizarr last reported it, and the way to move it |
| `setQuery(words)` | change words of the address of the window (`{ key: value }`, `null` takes one away), with no new load of the viewer: what a reload or a shared link keeps |

| the plugin answers | prop of `Vizarr` | |
| --- | --- | --- |
| `layers` | `additionalLayers` | deck.gl layers, drawn over the image |
| `onClick(point)` | `onPluginClick` | a click, in the coordinates of the view; `true` takes the click from vizarr |
| `onHover(point)` | `onPluginHover` | the point under the pointer, or `null` |
| `cursor` | `pluginCursor` | the pointer over the image |
| `panel` | `children` | a React node over the viewer: a list of regions |

`probe.js`, beside it, is a plugin that does each of these, and the one to copy. It
does nothing unless the address has `probe`:
`…&probe=<x>,<y>,<width>,<height>&view=<x>,<y>,<zoom>` draws a red rectangle, sets the
camera, and writes down the camera, the pointer and the last click that vizarr tells
it. The tests use it.

Three things that the check found:

- **The coordinates of the view are the ones of the image, in its unit**, and not
  pixels: micrometres for the data of Fractal. The demo image is 128 pixels of
  0.65 micrometres, and its bounds are 0 to 83.2. A region of a ROI table is in
  micrometres from the origin of the image, so it goes to a layer as it is. One
  unit is `2^zoom` pixels of the screen, and `target` is the point at the middle
  of the viewer (`onScreen` in `ui/src/lib/viewer/window.js`).
- **A layer must come from `./deck.js`**, and not from `@deck.gl/layers`. vizarr holds
  its own copy of deck.gl 9.0.41 and of luma.gl 9.0.28 inside its file, and gives no
  class of them out. A layer of the window is so from a second copy, the one of
  `ui/package.json`, which names the same versions exactly (`npm ls @deck.gl/core`
  shows one). Two copies do not work together as they come: the layer does not
  compile ("Vertex shader is not compiled"), because only a `Deck` tells the shaders
  of its copy about the hooks of deck.gl; and then it draws its shape at one point,
  because `value instanceof Buffer` is false for a buffer of the other copy.
  `deck.js` mends both for the copy of the window, in a few lines, with the reason
  for each. It is for these versions: read it again with a new vizarr. A plain overlay
  in SVG, placed with `onScreen`, needs none of this, and is the way back if a later
  vizarr breaks it.
- **The camera can be set when the image is there** (`info.imageBounds` is set and
  `info.isLoading` is false). Before that vizarr fits the image itself.

### The regions of a ROI table

`ui/src/lib/viewer/vizarr/regions.jsx`, the second plugin of the list. It is on when
the address of the window has `table`:

```
/view/<project>?node=<image>&table=<name>[&roi=<region>][&view=<x>,<y>,<zoom>]
```

- **The table** is read by the window from the server of the files, at
  `${source}/tables/<name>`, with `ui/src/lib/viewer/rois.js` on `zarrita` 0.7.7. The
  zarrita inside vizarr is 0.6, which reads no Zarr v3 `string`, and ngio writes the
  names of the rows and of the columns as such. The reader takes the ngio table
  specification (v1): `X`, the names of its columns in `var/_index`, the names of the
  regions in the index of `obs`, each index a plain array or a nullable group. That is
  a table in AnnData, ngio's default. A table in Parquet or in CSV (the attribute
  `backend`; the converter writes its fields of view in CSV) is one file in the group,
  `table.parquet` or `table.csv`, with the names of the regions in the column that
  `index_key` names: the reader reads it whole, Parquet with hyparquet, CSV with the
  reader of the preview. A table in JSON is refused, with the formats that are read.
- **The regions** are a `PolygonLayer` from `./deck.js`, in micrometres as the table
  has them: red, and yellow for the one chosen.
- **A click** in the image (`onClick`) chooses the smallest region under it
  (`regionAt` of `ui/src/lib/viewer/geometry.js`) and takes the click from vizarr; a
  click on no region takes the choice away and goes on to vizarr. A click in the list
  moves the camera to the region (`cameraOn`). The pointer is a hand over a region.
- **The address** keeps the region (`roi`) and the camera (`view`, written 300 ms
  after the camera rests), with `setQuery`. At the start the camera of `view` wins over
  the region of `roi`, and either is set once the image is there.
- **The table of the demo**: `segment` of the example tasks writes the box of each
  object of its label as a masking ROI table, `<label>_ROI_table`, with plain zarr in
  the layout of ngio 1.1. `tests/test_valid_ome_zarr.py` reads it with ngio.

### What was tried before

- **A panel of our own in the dataset pane** (`zarrita` to read, `ome-zarr.js` to
  turn a plane into pixels), under the record of the node. It worked, and it was
  the wrong place: the pane is narrow, so the picture was hard to see, and a label
  was drawn with an offset from its image (A25 in `docs/bugs.md`). It is removed.
- **The vizarr of hms-dbmi, built from its source** at one commit with a patch, as a
  page of its own in a frame of the window. It worked. It is replaced by the npm
  package of BioNGFF, see above.
- **viv**: layers for deck.gl, with the viewer around them ours to write; not tried
  in the application.

### What it does not do

- No view in three dimensions, no feature table, no points, no shapes: napari does
  these. The regions of a ROI table are drawn for one plane, all of them, and not on a
  plate or a well.
- A label whose image has no data, or that is not inside an image, opens alone, and
  vizarr shows it as an image of numbers.
- An object with a number above 16 777 216 can get the colour of its neighbour
  number: vizarr holds the numbers of a label as floats.
- After a click into a well of a plate, the address of the window still names the
  plate: "load again" shows the plate.
- An image with no `omero` block gets a message of vizarr at each start: "Using
  default channel names".
- vizarr asks first for the metadata files of Zarr v2, which a 0.5 dataset does not
  have: the file server answers 404, and the console of the browser shows it.
- The server sends `Cache-Control: no-store`: a step back in z reads its tiles again.
- **A remote runner.** With Slurm the dataset is on a cluster. The file server runs
  there, and the page needs a tunnel or a proxy to it, with a name for the origin
  that the browser accepts. This is not answered; it goes with phase 4, item 3.

### Tests

- The file server (`packages/fractal-system-tasks/tests/test_serve.py`): ranges, a
  path outside the dataset, a symbolic link out of it, the folder `fractal`, a wrong
  token, another Host, the origins, a connection that stays open, the end when idle
  and when the parent is gone.
- The runner and the application (`packages/fractal-runner-local/tests/test_serve.py`,
  `packages/fractal-app-lite/tests/test_projects.py`, `tests/test_api.py` with the
  real process).
- What the page works out (`ui/src/lib/viewer/window.test.js`): the node that a label
  or a table opens, which node has the button, the address of the window, the numbers
  of an address, and where a point of the view is on the screen. The regions
  (`geometry.test.js`): the region under a point, the camera on a region, the camera
  in the address.
- The window (`ui/tests/viewer.spec.js`), on the demo plate in Chrome. vizarr draws
  with WebGL, so each test looks at a picture of the window.
  - An image opens in a window with a name, and the picture is grey and not black. A
    label opens its image in the same window with the label on, and the picture has
    colours. A label that the image does not have is said. The plate draws, and a
    click on a well goes into it. A table of a well has no button. The viewer draws again after
    the file server ended. A node that the dataset does not have is an error text.
  - What the window adds: a `PolygonLayer` through `additionalLayers` has a red edge
    at the pixels where the camera puts it, and no red inside or outside; the camera
    that the window set comes back; the pointer and a click arrive in the coordinates
    of the view; a turn of the wheel is reported.
  - The regions of a ROI table: the button of the ROI table opens its image with
    `table=`; with a camera of the address, each side of each box is red at its place
    on the picture; a click on a region in the image chooses it in the list and the
    camera stays, yellow; a click on no region takes the choice away; a click in the
    list moves the camera to the region; a reload keeps the region and the camera; a
    feature table is said to be no ROI table.
  - A sharded image draws: the example convert task has the parameter `shards` for
    it. The one file of a level is read with ranges of bytes, through the real file
    server, one of them past the end of the file, and no read fails.
  - The page of a project and the page of the tasks load no script with React,
    Material UI or deck.gl; the window does.
- `ui/tests/real-plate.spec.js` ends with the window on a CellVoyager plate, on this
  machine only.
