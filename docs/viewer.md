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

## Later: a viewer in the page

Not built. The design, for a later phase:

- **What serves the pixels.** The server opens no file of a dataset, so it cannot
  serve the chunks of a Zarr array itself. The runner starts a small read-only HTTP
  server of files on the folder of the dataset, on the side of the disk: a system
  task `serve` that answers `GET` and `HEAD` for a path inside the dataset, with the
  same rule of a normal path, and nothing else. It listens on 127.0.0.1 with a port
  that the runner chooses, and a token in the URL; it ends with the run of the server
  or after a time with no request.
- **What draws them.** A viewer of OME-Zarr in the browser that reads Zarr v3 over
  HTTP: vizarr, or viv for a viewer of our own. The page embeds it in a panel of the
  tab Dataset, with the URL of the node on the file server.
- **CORS and the guard.** The file server answers only the origin of the app, and the
  page asks the app for its URL and token; the guard of the app does not change.
- **A remote runner.** With Slurm, the dataset is on a cluster: the file server runs
  there, and the app needs a tunnel or a proxy to it. That is the question to answer
  before the build, with phase 4, item 3.
- **Tests.** The file server: a path outside the dataset, a symbolic link out of it,
  a range request. The page: a Playwright test that opens the demo plate and reads a
  pixel of the canvas.
