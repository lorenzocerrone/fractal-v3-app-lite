# The viewer

## napari, through the runner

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

## In a window of the browser: vizarr

Beside "Open in napari", the record of a plate, a well, an image or a label with data
has the button "Open in vizarr". It opens a small window of the browser, with
[vizarr](https://github.com/hms-dbmi/vizarr) on that node:

- **An image**: its channels in their colours, with a range for each, a slider for z
  and for time, and pan and zoom that read the pyramid tile by tile. The names of its
  labels are in the menu, and each one goes over the image with its own opacity.
- **A label** opens the image that it is of, with that label on from the start: each
  object in a colour, over the pixels.
- **A plate**: its wells in one picture, by row and column. **A well**: its images.

The window has a name, so the next node opens in the same window, and a click with
a key of the browser (a new tab) stays a plain link. Nothing of the viewer is in the
dataset pane: the pane keeps its room for the tree and the record.

### The window

The address of the window is a page of the application, with no top bar:

```
/view/<project>?node=<path of the node>[&labels=<name of a label>]
```

It has one line above the picture, with the path of the node and "load again", and
vizarr below it in a frame. The page asks the application where the files are (next
part), and gives the address of the node to vizarr:

```
/vizarr/index.html?source=<address of the node>[&show_labels=<name>]
```

The application serves vizarr itself, beside its own page. So vizarr has the origin
of the application, which is the one origin that the server of the files answers.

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

### How vizarr comes: a build from its source

npm has only vizarr 0.3.0, of 2021, which reads Zarr v2. The Python package of
vizarr holds no page. The current vizarr reads OME-Zarr 0.5, plates and labels, and
it comes only from its source. So:

```
pixi run -e app build-vizarr
```

takes the source at one commit (`ui/vizarr/build.mjs` names it), applies
`ui/vizarr/fractal.patch`, builds it with the pnpm that vizarr names, and puts the
page in `ui/static/vizarr`, which git ignores and which the build of the UI copies.
It needs git and the network one time, about 20 seconds; a second run with the same
commit and the same patch does nothing. The result is 2.9 MB, and loads only in the
window. With no build the application works, and the window says which command to
run: `/vizarr/…` answers 404 and never the page of the application.

The patch is small, and each part of it is a thing that did not work here:

| part | what was wrong | the change |
| --- | --- | --- |
| `src/ome.ts` | The labels of an OME-Zarr 0.5 image are not found: the list of the labels is read beside the key `ome` and not under it. | One call of vizarr's own `resolveAttrs`. |
| `src/layers/label-layer.ts` | Chrome refuses the program that draws a label: "Two textures of different types use the same sampler location". This is the open issue 292 of vizarr. | The numbers of the objects go in a texture of floats, as `BioNGFF/biongff-viewer` does (its pull request 16). |
| the same file | With the deck.gl that vizarr uses now, the opacity of a label is never given to its program, so the objects are drawn with opacity 0. | The layer gives it. |
| `src/io.ts` | Each label starts off, and the address has no word to turn one on. | `show_labels=<name>` in the address, or `all`. |

The first three are bugs of vizarr at that commit, and nothing of this application.
None of them was sent to vizarr yet.

### What was tried before

- **A panel of our own in the dataset pane** (`zarrita` to read, `ome-zarr.js` to
  turn a plane into pixels), under the record of the node. It worked, and it was
  the wrong place: the pane is narrow, so the picture was hard to see, and a label
  was drawn with an offset from its image (A25 in `docs/bugs.md`). It is removed.
- **vizarr 0.3.0 from npm**: Zarr v2 only. **viv**: layers for deck.gl, with the
  viewer around them ours to write; not tried.

### What it does not do

- No view in three dimensions, no table, no points, no shapes: napari does these.
- A label whose image has no data, or that is not inside an image, opens alone, and
  vizarr shows it as an image of numbers.
- An object with a number above 16 777 216 can get the colour of its neighbour
  number: the patch holds the numbers as floats.
- A click on a well of a plate is vizarr's own: it opens that well in a new tab,
  with no line above it and with nothing that keeps the file server alive.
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
  real process, and there the 404 of a viewer that is not built).
- What the page works out (`ui/src/lib/viewer/window.test.js`): the node that a label
  opens, and the two addresses.
- The window (`ui/tests/viewer.spec.js`): the demo plate in Chrome, with the vizarr
  of the build. An image opens in a window with a name; the picture of the window is
  grey and not black; a label opens its image in the same window and the picture has
  colours; the plate draws; a table has no button; the viewer draws again after the
  file server ended; a node that the dataset does not have is an error text.
  `ui/tests/real-plate.spec.js` ends with the window on a CellVoyager plate, on this
  machine only. The build of vizarr is a step of `ui-test`, so the CI builds it too.
