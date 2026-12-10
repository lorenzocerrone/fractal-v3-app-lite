"""What the application does on the desktop of its user: napari on a node, and the
folders of the place for a user who chooses the folder of a dataset.

Of the application only: these are no jobs, and the server needs neither, since it
assigns the folder of each dataset (docs/roadmap.md, phase 4, item 3). The folders
come from the program ``fractal-system-task folders``, on the side of the disk, which
the runner starts as a command: the runner lists no folder, and the application
opens no file of a dataset.
"""

import json
import os
import subprocess
from pathlib import Path
from typing import Any

from fractal_runner_local import one_name
from fractal_spec.models.node.db import DatasetRecord

from fractal_app_lite.errors import Refused


def normal_path(path: object) -> bool:
    """True for a relative path in its normal form, with ``/``: no empty part, no
    ``.``, no ``..``, no ``\\`` and no NUL. The path of a node is one."""
    if not isinstance(path, str) or not path or path.startswith("/"):
        return False
    if "\\" in path or "\0" in path:
        return False
    return all(part not in ("", ".", "..") for part in path.split("/"))


class Desktop:
    def __init__(self, runner: Any, work: str | Path, viewer: str | Path | None = None):
        """``runner`` starts the program of the folders. ``work`` holds the work
        folder of each dataset, where napari writes its log (``viewer.log``).
        ``viewer`` is the folder ``bin`` of the environment of napari, or None."""
        self.runner = runner
        self.work_root = Path(work)
        self.viewer = Path(viewer) if viewer is not None else None

    def open_viewer(self, dataset: DatasetRecord, path: str) -> int:
        """Start napari on one node of a dataset, with the reader of OME-Zarr, and
        return at once with its process id. napari runs on its own: nothing waits
        for it, and the user closes it. The application opens no file of the
        dataset: it gives napari the folder of the node."""
        if not normal_path(path):
            raise Refused(f"{path!r} is not the path of a node of the dataset")
        if self.viewer is None or not (self.viewer / "napari").is_file():
            raise Refused(
                "no viewer: install the environment viewer (pixi install -e viewer), "
                "or set FRACTAL_LITE_VIEWER_BIN"
            )
        if not one_name(dataset.name):
            raise ValueError(f"{dataset.name!r} is not a name for the work folder of a dataset")
        folder = self.work_root / dataset.name
        folder.mkdir(parents=True, exist_ok=True)
        path_variable = f"{self.viewer}{os.pathsep}{os.environ.get('PATH', '')}"
        with (folder / "viewer.log").open("ab") as log:
            process = subprocess.Popen(
                [
                    str(self.viewer / "napari"),
                    "--plugin",
                    "napari-ome-zarr",
                    str(Path(dataset.folder) / path),
                ],
                stdin=subprocess.DEVNULL,
                stdout=log,
                stderr=subprocess.STDOUT,
                env=os.environ | {"PATH": path_variable},
                start_new_session=True,  # it outlives a stop of the server
            )
        return process.pid

    def folders(self, path: str | None = None, hidden: bool = False) -> dict:
        """The folders inside a folder of the place: the answer of
        ``fractal-system-task folders``, see ``fractal_system_tasks.folders``."""
        if path is not None and not isinstance(path, str):
            raise Refused(f"{path!r} is not the path of a folder")
        arguments = ["fractal-system-task", "folders"]
        if path:
            arguments.append(path)
        if hidden:
            arguments.append("--hidden")
        text = self.runner.command(arguments)
        try:
            answer = json.loads(text)
        except ValueError as error:
            raise Refused(f"the program of the folders gave no answer: {error}") from error
        if not isinstance(answer, dict):
            raise Refused("the program of the folders gave no answer")
        return answer
