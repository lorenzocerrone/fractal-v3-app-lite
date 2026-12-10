"""The viewer: the desktop of the application starts napari on the folder of a node,
and waits not."""

import time

import pytest
from fractal_app_lite.desktop import Desktop, normal_path
from fractal_app_lite.errors import Refused
from fractal_spec.models.node.db import DatasetRecord

FAKE = '#!/bin/sh\necho "$@" > "$(dirname "$0")/args"\n'


@pytest.mark.parametrize(
    "path,normal",
    [
        ("plate.zarr", True),
        ("plate.zarr/A/1/0/labels/nuclei", True),
        ("", False),
        ("/plate.zarr", False),
        ("plate.zarr/../../etc", False),
        ("plate.zarr/./A", False),
        ("plate.zarr//A", False),
        ("plate.zarr/", False),
        ("plate.zarr\\A", False),
        ("plate\0.zarr", False),
        (None, False),
    ],
)
def test_the_normal_path_of_a_node(path, normal):
    assert normal_path(path) is normal


def test_napari_starts_on_the_folder_of_the_node(tmp_path):
    viewer = tmp_path / "viewer"
    viewer.mkdir()
    (viewer / "napari").write_text(FAKE)
    (viewer / "napari").chmod(0o755)
    runner = Desktop(None, tmp_path / "work", viewer)
    dataset = DatasetRecord(name="screen", folder=str(tmp_path / "data"), ome_zarr_version="0.5")
    assert runner.open_viewer(dataset, "plate.zarr/A/1/0") > 0
    for _ in range(100):
        if (viewer / "args").exists():
            break
        time.sleep(0.05)
    wanted = f"--plugin napari-ome-zarr {tmp_path / 'data' / 'plate.zarr/A/1/0'}\n"
    assert (viewer / "args").read_text() == wanted
    assert (tmp_path / "work" / "screen" / "viewer.log").exists()
    with pytest.raises(Refused, match="not the path of a node"):
        runner.open_viewer(dataset, "../outside")
    with pytest.raises(Refused, match="no viewer"):
        Desktop(None, tmp_path / "work").open_viewer(dataset, "plate.zarr")


class Commands:
    """A runner that answers the program of the folders, and says what it was asked."""

    def __init__(self, answer):
        self.answer, self.asked = answer, []

    def command(self, arguments):
        self.asked.append(list(arguments))
        return self.answer


def test_the_folders_come_from_the_program_that_the_runner_starts(tmp_path):
    runner = Commands('{"path": "/data", "folders": []}')
    desktop = Desktop(runner, tmp_path / "work")
    assert desktop.folders("/data", hidden=True) == {"path": "/data", "folders": []}
    assert desktop.folders() == {"path": "/data", "folders": []}
    assert runner.asked == [
        ["fractal-system-task", "folders", "/data", "--hidden"],
        ["fractal-system-task", "folders"],
    ]
    for wrong in ("not json", "[1]"):
        with pytest.raises(Refused, match="gave no answer"):
            Desktop(Commands(wrong), tmp_path / "work").folders("/data")
