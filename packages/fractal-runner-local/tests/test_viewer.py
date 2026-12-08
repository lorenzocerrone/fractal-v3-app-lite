"""The viewer: the runner starts napari on the folder of a node, and waits not."""

import time

import pytest
from fractal_runner_local import CommandFailed, LocalRunner, normal_path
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
    runner = LocalRunner(tmp_path / "work", tmp_path, viewer=viewer)
    dataset = DatasetRecord(name="screen", folder=str(tmp_path / "data"), ome_zarr_version="0.5")
    assert runner.open_viewer(dataset, "plate.zarr/A/1/0") > 0
    for _ in range(100):
        if (viewer / "args").exists():
            break
        time.sleep(0.05)
    wanted = f"--plugin napari-ome-zarr {tmp_path / 'data' / 'plate.zarr/A/1/0'}\n"
    assert (viewer / "args").read_text() == wanted
    assert (tmp_path / "work" / "screen" / "viewer.log").exists()
    with pytest.raises(CommandFailed, match="not the path of a node"):
        runner.open_viewer(dataset, "../outside")
    with pytest.raises(CommandFailed, match="no viewer"):
        LocalRunner(tmp_path / "work", tmp_path).open_viewer(dataset, "plate.zarr")
