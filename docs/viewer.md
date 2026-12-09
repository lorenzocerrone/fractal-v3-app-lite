# The viewer

## Today: napari through the runner

In the dataset pane of a project, a plate, a well, an image or a label with data has
the button "Open in napari". The page sends `POST /api/datasets/{dataset}/view` with the path
of the node. The application checks that the node is a record of the dataset, of a
type that napari reads, and asks the runner to open it. The runner starts

```
napari --plugin napari-ome-zarr <folder of the dataset>/<path of the node>
```

from the environment `viewer` (`pixi install -e viewer`: napari 0.10 and
`napari-ome-zarr` 0.11), or from `FRACTAL_LITE_VIEWER_BIN`. It does not wait:
napari is a process of its own, in its own session, and what it prints goes to
`viewer.log` in the work folder of the dataset. A path that is not in its normal form
is refused by the runner as well.

The application opens no file of the dataset: it passes a path. So the rule of the
two sides holds, and the viewer works only where the runner and the dataset are on
the machine of the user, which is the case of the local runner.

## In the page

The record of a plate, a well, an image or a label has a part "view", above the
rest of the record. It shows:

- **An image**: one plane, with each channel in its colour, one added to the other.
  The user picks the plane in z and in time, which channels show, the range of
  values of each channel (empty means the least and the most of the plane, which
  the fields show), the level of the pyramid, and a zoom. The names, the colours
  and the ranges come from the `omero` block of the image when it has one. With no
  block one channel is grey, and three are red, green and blue.
- **A label**: each object in a colour of its own, over the image that the label is
  of. From an image, "objects of" puts one of its labels over it.
- **A plate**: one small picture for each well, by row and column: the first image of
  the well, at its middle plane. **A well**: each of its images. A click goes to the
  image.

"⤢ larger" shows the same view in a window of the page, on the same plane. The line
above the record moves, to give the view more height. The part "view" folds, and
the browser keeps that: a folded view loads nothing and starts nothing.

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

The runner starts it (`Runner.serve`), one for a dataset, and finds it again for the
next question. The page asks the application:

```
POST   /api/datasets/{dataset}/files    →  {"url": "http://127.0.0.1:<port>/<token>", "ome_zarr_version": "0.5"}
DELETE /api/datasets/{dataset}/files       ends it
```

The application passes the origin of the request, which its guard checked, and the
OME-Zarr version of the dataset, so the page asks for the metadata files of that
version and for no other. The page that leaves a project ends the server, and so
does the removal of a project. When a read fails, the page asks for the address one
time more: a new address is a new server, and the view reads again.

### What draws them: the check, and the choice

Three ways were looked at. Only the first was run, on the demo plate (OME-Zarr 0.5,
one channel, no `omero` block) and on a CellVoyager plate (0.5, three channels, nine
planes, labels in three dimensions). The other two were read on npm, not run.

| | OME-Zarr 0.5 (Zarr v3) | what it gives | how it comes |
| --- | --- | --- | --- |
| `ome-zarr.js` 0.0.23 with `zarrita` 0.7 | read both datasets; its page says 0.1 to 0.5 | one plane of one image, as pixels; no plate, no viewer | npm, two small packages |
| vizarr | the 0.3.0 of npm reads with zarr.js, which is Zarr v2 | a whole viewer, with pan and zoom on the GPU | npm has only 0.3.0, with React 17, deck.gl 8 and Material UI 4; a current one only from its source |
| viv 0.23 | not tried; its loaders use `zarrita` 0.5 | layers for deck.gl that read tiles; the viewer around them is ours to write | npm, with deck.gl |

The choice is `zarrita` to read and `ome-zarr.js` to turn planes into pixels, with a
panel of our own around them (`ui/src/lib/viewer/`). The two read both datasets at
the first try. The page knows the plate from the node records of the application,
so it needs no reader of the plate metadata: a plate is a grid of pictures of
images. A label is one read of a plane and one colour for each number. The cost is
what the panel does not do, below. vizarr from its source, or viv, is the way to pan
and zoom a large image tile by tile, and stays open for later.

The parts load with the first view, not with the page: the panel, the two libraries,
and the codec that an array needs (zstd, blosc), each a file of its own.

### What it does not do

- It reads a whole plane at one level of the pyramid, and starts at the first level
  with at most 1024 pixels on a side. A zoom makes those pixels larger; it reads no
  finer tile. The user can pick a finer level, and the page then reads all of it.
- No view in three dimensions, no table, no points, no shapes: napari does these.
- A plate reads one picture for each well, four at a time, about ten small
  requests each. A plate of 384 wells takes a while.
- The server sends `Cache-Control: no-store`, and the page keeps no chunk: a step
  in z reads its planes again. On the CellVoyager plate a step takes about a tenth
  of a second.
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
- What the panel works out (`ui/src/lib/viewer/planes.test.js`): the level, the
  channels and their ranges, the colours of a label, the grid of a plate.
- The page (`ui/tests/viewer.spec.js`): the demo plate in Chrome. It reads the
  pixels of the canvas for an image, a range, a level, a label and the larger view;
  the pictures of a plate; that no request to the file server is refused; and that
  a view draws after the file server ended. `ui/tests/real-plate.spec.js` ends with
  the viewer on a CellVoyager plate, on this machine only.
