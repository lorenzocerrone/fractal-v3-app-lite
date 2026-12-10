"""The task with no framework, on a small image that ngio writes. A stand-in model
gives known masks; one test runs Cellpose-SAM itself when its weights are on the
machine (they are about 1 GB: no test downloads them)."""

from pathlib import Path

import cellpose_tasks.tasks as tasks
import ngio
import numpy as np
import pytest
from cellpose_tasks import package


def node(dataset, path, **more):
    return {
        "path": path,
        "dataset_folder": str(dataset),
        "absolute_path": str(dataset / path),
        **more,
    }


def discs(shape, centres, radius, value=3000):
    grid = np.indices(shape)
    data = np.full(shape, 100, dtype="uint16")
    for centre in centres:
        near = sum((axis - at) ** 2 for axis, at in zip(grid, centre, strict=True)) <= radius**2
        data[near] = value
    return data


CENTRES = [(30, 30), (30, 90), (90, 60)]


@pytest.fixture
def dataset(tmp_path):
    """An image of 2 channels, 1 z plane, 128 by 128, 2 levels: three discs in DAPI."""
    folder = tmp_path / "screen"
    first = discs((128, 128), CENTRES, 12)
    ngio.create_ome_zarr_from_array(
        folder / "image.zarr",
        np.stack([first, np.full_like(first, 7)])[:, None],
        pixelsize=0.5,
        axes_names="czyx",
        channels_meta=["DAPI", "GFP"],
        levels=2,
        ngff_version="0.5",
        consolidation_mode="auto",
    )
    return folder


class Model:
    """A stand-in for Cellpose: it records what it gets, and labels the bright pixels
    of the first channel as one object."""

    def __init__(self):
        self.calls = []

    def eval(self, data, **options):
        self.calls.append((data, options))
        masks = (data[..., 0] > 1000).astype("int32")
        return masks, None, None


@pytest.fixture
def model(monkeypatch):
    stand_in = Model()
    monkeypatch.setattr(tasks, "_model", lambda: stand_in)
    return stand_in


def segment(dataset, **parameters):
    return package.run(
        "cellpose_segmentation",
        {
            "primary": {"name": "image", "node": node(dataset, "image.zarr")},
            "parameters": {"label_name": "nuclei", "channel": "DAPI", **parameters},
        },
    )


def test_the_label_at_the_level_of_the_segmentation(dataset, model):
    output = segment(dataset, level=1, diameter=12.0)
    assert [(one["type"], one["path"]) for one in output["changesets"]] == [
        ("add_label", "image.zarr/labels/nuclei")
    ]
    ((data, options),) = model.calls
    # One channel at the level 1: 64 by 64, channels last.
    assert data.shape == (64, 64, 1)
    assert options["channel_axis"] == -1 and options["diameter"] == 12.0
    assert options["flow_threshold"] == 0.4 and options["cellprob_threshold"] == 0.0
    label = ngio.open_label(dataset / "image.zarr/labels/nuclei")
    # The label has the pixels of the level 1 (1 micrometre), with one level below.
    assert label.pixel_size.x == pytest.approx(1.0)
    assert label.get_as_numpy(axes_order=("y", "x")).shape == (64, 64)
    assert label.get_as_numpy().max() == 1


def test_two_channels(dataset, model):
    segment(dataset, level=0, second_channel="GFP")
    ((data, _),) = model.calls
    assert data.shape == (128, 128, 2)
    assert (data[..., 1] == 7).all()


def test_an_image_with_no_object_warns(dataset, monkeypatch):
    class Empty(Model):
        def eval(self, data, **options):
            return np.zeros(data.shape[:2], "int32"), None, None

    monkeypatch.setattr(tasks, "_model", lambda: Empty())
    output = segment(dataset)
    assert output["warnings"] == ["no object in image.zarr"]


def test_a_channel_that_is_absent(dataset, model):
    with pytest.raises(Exception, match="nuclear"):
        segment(dataset, channel="nuclear")


WEIGHTS = Path.home() / ".cellpose" / "models" / "cpsam_v2"  # the default of Cellpose 4.2


@pytest.mark.skipif(not WEIGHTS.exists(), reason="the weights of Cellpose-SAM are not here")
def test_cellpose_sam_finds_the_three_discs(dataset):
    segment(dataset, level=0)
    labels = ngio.open_label(dataset / "image.zarr/labels/nuclei").get_as_numpy(
        axes_order=("y", "x")
    )
    assert len(np.unique(labels)) - 1 == 3
    for y, x in CENTRES:
        assert labels[y, x] > 0
