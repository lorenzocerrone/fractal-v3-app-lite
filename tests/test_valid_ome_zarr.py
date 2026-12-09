"""Item 4 of phase 2 of docs/roadmap.md: what the tasks, the harness and the apply
write is OME-Zarr 0.5 for a library that is not of this repository. ngio opens each
node of the dataset of the story, see ``tests/helpers/ome.py``."""

import json
import sys
from pathlib import Path

import ngio
import numpy as np
import pytest
from fractal_app_lite import Application
from fractal_disk import v05
from fractal_runner_local import LocalRunner

from tests.helpers.ome import open_each_node
from tests.test_story import workflow


@pytest.fixture
def story(tmp_path):
    home, raw = tmp_path / "home", tmp_path / "raw"
    runner = LocalRunner(home / "work", Path(sys.executable).parent)
    app = Application(home, runner)
    runner.command(["example-tasks", "make-raw", str(raw), "AB", "2", "2"])
    app.register_command("example-tasks")
    app.register_dataset("screen", str(tmp_path / "screen"))
    return app, raw, tmp_path / "screen"


@pytest.mark.filterwarnings("error:.*not specified in.*metadata")
def test_ngio_opens_each_node_of_the_story(story):
    app, raw, folder = story
    app.write_workflow("screen", workflow(raw))
    assert app.scan("screen")[0].error is None
    # After the scan: a plate and its wells, with no image yet.
    found = open_each_node(folder)
    assert len(found["plate"]) == 1 and len(found["well"]) == 4 and "image" not in found
    assert app.run("screen").state == "complete"
    found = open_each_node(folder)
    assert {kind: len(paths) for kind, paths in found.items()} == {
        "plate": 1,
        "well": 4,
        "image": 8,
        "label": 8,
        "table": 20,
    }
    plate = ngio.open_ome_zarr_plate(folder / "plate.zarr", mode="r")
    assert plate.rows == ["A", "B"] and plate.columns == ["1", "2"]
    assert sorted(plate.wells_paths()) == ["A/1", "A/2", "B/1", "B/2"]
    image = ngio.open_ome_zarr_container(folder / "plate.zarr/A/1/0", mode="r")
    assert image.list_labels() == ["nuclei"]
    assert image.list_tables() == ["nuclei_ROI_table", "nuclei"]
    # The masking ROI table of `segment`, written with no ngio: ngio reads each box,
    # and each one holds its object and nothing of another, in the pixels of the label.
    rois = image.get_masking_roi_table("nuclei_ROI_table")
    assert rois.reference_label == "nuclei"
    label = image.get_label("nuclei")
    assert len(rois.rois()) == label.get_array().max() > 0
    for roi in rois.rois():
        box = label.get_roi(roi)
        assert np.any(box == roi.label)
        assert set(np.unique(box)) <= {0, roi.label}
    # After a delete of the user: each list names what is left.
    app.delete_nodes("screen", [{"path": "plate.zarr/B/2"}])
    found = open_each_node(folder)
    assert len(found["well"]) == 3 and len(found["image"]) == 6
    plate = ngio.open_ome_zarr_plate(folder / "plate.zarr", mode="r")
    assert sorted(plate.wells_paths()) == ["A/1", "A/2", "B/1"]


def block(folder: Path) -> dict:
    return json.loads((folder / "zarr.json").read_text())["attributes"].get("fractal")


def test_a_write_of_ngio_keeps_the_fractal_block_and_a_write_of_the_block_keeps_the_rest(
    tmp_path,
):
    """The harness, the apply and a task of a later step write the same document of a
    node. Each one keeps what the others wrote."""
    dataset = tmp_path / "screen"
    data = np.zeros((2, 32, 32), dtype="uint16")
    ngio.create_ome_zarr_from_array(
        dataset / "image.zarr",
        data,
        pixelsize=0.5,
        axes_names="cyx",
        channels_meta=["DAPI", "GFP"],
        levels=2,
        ngff_version="0.5",
        consolidation_mode="auto",
    )
    v05.write_block(dataset, "image.zarr", {"role": "image", "hash": "0" * 64, "values": {}})
    written = block(dataset / "image.zarr")
    container = ngio.open_ome_zarr_container(dataset / "image.zarr")
    assert container.channel_labels == ["DAPI", "GFP"]  # the block changed no metadata
    # ngio writes the document of the image, and the lists of its labels and tables.
    container.set_channel_labels(["nuclei", "membrane"])
    container.derive_label("cells")
    assert block(dataset / "image.zarr") == written
    # The disk side writes the list of the labels and the block again.
    v05.list_node(dataset, "label", "image", "image.zarr", "image.zarr/labels/more", "more")
    v05.write_block(dataset, "image.zarr", written | {"values": {"well": "A1"}})
    container = ngio.open_ome_zarr_container(dataset / "image.zarr", mode="r")
    assert container.channel_labels == ["nuclei", "membrane"]
    assert container.list_labels() == ["cells", "more"]
    assert block(dataset / "image.zarr")["values"] == {"well": "A1"}
