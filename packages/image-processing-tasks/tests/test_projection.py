"""The projection runs with no framework, from hand-written task inputs, on a small
plate that ngio writes."""

import json
import subprocess
import sys
from pathlib import Path

import ngio
import numpy as np
import pytest
from image_processing_tasks import package

# Two wells, the second with two images.
IMAGES = [("A", "01", "0"), ("B", "03", "0"), ("B", "03", "1")]
SHAPE = (2, 5, 16, 16)  # c, z, y, x


def node(dataset, path, **more):
    return {
        "path": path,
        "dataset_folder": str(dataset),
        "absolute_path": str(dataset / path),
        **more,
    }


def stack(seed):
    """Values that differ along z, so that each method gives another answer."""
    return np.random.default_rng(seed).integers(0, 1000, SHAPE).astype("uint16")


@pytest.fixture
def plate(tmp_path):
    folder = tmp_path / "screen"
    ngio.create_empty_plate(
        folder / "plate.zarr",
        name="plate",
        images=[ngio.ImageInWellPath(row=r, column=c, path=i) for r, c, i in IMAGES],
        ngff_version="0.5",
    )
    for k, (row, column, image) in enumerate(IMAGES):
        ngio.create_ome_zarr_from_array(
            folder / f"plate.zarr/{row}/{column}/{image}",
            stack(k),
            pixelsize=0.5,
            z_spacing=2.0,
            axes_names="czyx",
            channels_meta=["DAPI", "GFP"],
            levels=2,
            ngff_version="0.5",
            consolidation_mode="auto",
        )
    return folder


def init(folder, name="plate_mip", images=None):
    images = images or (lambda: [node(folder, f"plate.zarr/{r}/{c}/{i}") for r, c, i in IMAGES])
    return package.run(
        "project_init",
        {
            "primary": {"name": "plate", "node": node(folder, "plate.zarr")},
            "secondary": {"dataset": node(folder, "."), "images": images()},
            "parameters": {"output_plate_name": name},
        },
    )


def compute(folder, unit, **parameters):
    return package.run(
        "project_compute",
        {
            "primary": {
                "name": "unit",
                "node": node(folder, unit["parent"]["path"], **unit_node(unit)),
            },
            "secondary": {"well": node(folder, unit["parent"]["path"])},
            "parameters": parameters,
        },
    )


def unit_node(unit):
    """The node of a unit as a job gets it: the path of its well, its id and its value."""
    return {"id": f"{unit['parent']['path']}/{unit['key']}", "value": unit["value"]}


def test_the_init_writes_the_plate_its_wells_and_one_unit_for_each_image(plate):
    output = init(plate)
    changesets = output["changesets"]
    assert [(one["type"], one.get("path") or one.get("key")) for one in changesets] == [
        ("add_plate", "plate_mip.zarr"),
        ("add_well", "plate_mip.zarr/A/01"),
        ("add_value", "0"),
        ("add_well", "plate_mip.zarr/B/03"),
        ("add_value", "0"),
        ("add_value", "1"),
    ]
    units = [one for one in changesets if one["type"] == "add_value"]
    assert [one["value"] for one in units] == [
        {"source": "plate.zarr/A/01/0", "acquisition": None},
        {"source": "plate.zarr/B/03/0", "acquisition": None},
        {"source": "plate.zarr/B/03/1", "acquisition": None},
    ]
    assert units[1]["parent"]["path"] == "plate_mip.zarr/B/03"
    # The plate and its wells are on disk, and they list nothing: the apply lists.
    plate_meta = json.loads((plate / "plate_mip.zarr/zarr.json").read_text())
    assert plate_meta["attributes"]["ome"]["plate"]["wells"] == []


def test_an_image_that_is_not_in_a_well_of_the_plate_is_refused(plate):
    with pytest.raises(ValueError, match=r"is not an image of a well of plate\.zarr"):
        init(plate, images=lambda: [node(plate, "plate.zarr/A/01/0/labels/x/0")])


@pytest.mark.parametrize(
    ("method", "reduce", "dtype"),
    [
        ("mip", np.max, "uint16"),
        ("mean", np.mean, "float32"),
        ("min", np.min, "uint16"),
        ("sum", np.sum, "float32"),
    ],
)
def test_each_method_reduces_z_at_each_level(plate, method, reduce, dtype):
    units = [one for one in init(plate)["changesets"] if one["type"] == "add_value"]
    output = compute(plate, units[2], method=method)
    assert [(one["type"], one["path"]) for one in output["changesets"]] == [
        ("add_image", "plate_mip.zarr/B/03/1")
    ]
    projected = ngio.open_ome_zarr_container(plate / "plate_mip.zarr/B/03/1")
    assert projected.levels == 2
    assert projected.channel_labels == ["DAPI", "GFP"]
    image = projected.get_image()
    assert image.shape == (2, 1, 16, 16)
    assert str(image.dtype) == dtype
    expected = reduce(stack(2), axis=1, keepdims=True).astype(dtype)
    np.testing.assert_allclose(image.get_as_numpy(), expected, rtol=1e-6)
    # The second level is the first, smaller.
    assert projected.get_image(path="1").shape == (2, 1, 8, 8)
    # Same pixel size in y and x as the source.
    assert image.pixel_size.x == 0.5


def test_an_image_with_no_z_is_refused(tmp_path):
    folder = tmp_path / "screen"
    ngio.create_empty_plate(
        folder / "plate.zarr",
        name="plate",
        images=[ngio.ImageInWellPath(row="A", column="01", path="0")],
        ngff_version="0.5",
    )
    ngio.create_ome_zarr_from_array(
        folder / "plate.zarr/A/01/0",
        np.zeros((16, 16), "uint16"),
        pixelsize=0.5,
        ngff_version="0.5",
        consolidation_mode="auto",
    )
    image = [node(folder, "plate.zarr/A/01/0")]
    unit = next(
        one
        for one in init(folder, images=lambda: image)["changesets"]
        if one["type"] == "add_value"
    )
    with pytest.raises(ValueError, match="has no axis z"):
        compute(folder, unit)


def test_the_command(plate, tmp_path):
    command = Path(sys.executable).with_name("image-processing-tasks")
    task_input = {
        "primary": {"name": "plate", "node": node(plate, "plate.zarr")},
        "secondary": {"dataset": node(plate, "."), "images": [node(plate, "plate.zarr/A/01/0")]},
        "parameters": {"output_plate_name": "plate_mip"},
    }
    (tmp_path / "in.json").write_text(json.dumps(task_input))
    subprocess.run(
        [command, "project_init", tmp_path / "in.json", tmp_path / "out.json"], check=True
    )
    output = json.loads((tmp_path / "out.json").read_text())
    assert output["changesets"][0]["path"] == "plate_mip.zarr"


def test_the_acquisition_and_the_roi_tables_of_the_source(tmp_path):
    """An image of acquisition 1 with a ROI table of 5 z planes: the projected image
    has the acquisition, and the table with one plane."""
    from ngio.common import Roi
    from ngio.tables import RoiTable

    folder = tmp_path / "screen"
    ngio.create_empty_plate(
        folder / "plate.zarr",
        name="plate",
        images=[ngio.ImageInWellPath(row="A", column="01", path="0", acquisition_id=1)],
        ngff_version="0.5",
    )
    image = folder / "plate.zarr/A/01/0"
    ngio.create_ome_zarr_from_array(
        image,
        stack(0),
        pixelsize=0.5,
        z_spacing=2.0,
        axes_names="czyx",
        channels_meta=["DAPI", "GFP"],
        ngff_version="0.5",
        consolidation_mode="auto",
    )
    roi = Roi.from_values({"x": (0.0, 8.0), "y": (0.0, 8.0), "z": (0.0, 10.0)}, name="FOV_1")
    ngio.open_ome_zarr_container(image).add_table("FOV_ROI_table", RoiTable([roi]))
    images = [node(folder, "plate.zarr/A/01/0")]
    unit = next(
        one
        for one in init(folder, images=lambda: images)["changesets"]
        if one["type"] == "add_value"
    )
    assert unit["value"]["acquisition"] == 1
    output = compute(folder, unit)
    assert [(one["type"], one["path"]) for one in output["changesets"]] == [
        ("add_image", "plate_mip.zarr/A/01/0"),
        ("add_table", "plate_mip.zarr/A/01/0/tables/FOV_ROI_table"),
    ]
    assert output["changesets"][0]["values"] == {"acquisition": 1}
    from ngio.tables import open_table

    projected = open_table(folder / "plate_mip.zarr/A/01/0/tables/FOV_ROI_table", mode="r")
    (only,) = projected.rois()
    # One z plane, of the size of the z spacing; y and x as in the source.
    assert only.get("z").length == 2.0
    assert only.get("x").length == 8.0
