"""Each task runs with no framework, from a hand-written task input."""

import json
import subprocess
import sys
from pathlib import Path

import numpy as np
import pytest
import zarr
from example_tasks import make_raw, package
from fractal_spec.models.task.common import Manifest
from fractal_task_lib import NodeExists, ParametersNotValid

MANIFEST = Path(__file__).parents[1] / "manifest.json"


def node(dataset, path, **more):
    return {
        "path": path,
        "dataset_folder": str(dataset),
        "absolute_path": str(dataset / path),
        **more,
    }


@pytest.fixture
def dataset(tmp_path):
    make_raw(tmp_path / "raw", rows="A", columns=1, fields=2)
    folder = tmp_path / "screen"
    folder.mkdir()
    return folder


def test_the_manifest():
    manifest = package.manifest()
    assert [task.name for task in manifest.tasks] == [
        "convert_compute",
        "segment",
        "measure",
        "well_table",
    ]
    assert manifest.tasks[1].parameters["required"] == ["label_name"]
    assert manifest.tasks[1].command == "example-tasks segment"
    # The file of the package is the manifest that the functions give.
    assert Manifest.model_validate_json(MANIFEST.read_text()) == manifest


def test_the_tasks_one_after_the_other(dataset, tmp_path):
    raw = str(tmp_path / "raw")
    scan = package.run(
        "convert_init",
        {"dataset_folder": str(dataset), "parameters": {"raw_path": raw, "plate_name": "plate"}},
    )
    kinds = [(one["type"], one.get("path") or one["key"]) for one in scan["changesets"]]
    assert kinds == [
        ("add_plate", "plate.zarr"),
        ("add_well", "plate.zarr/A/1"),
        ("add_value", "0"),
        ("add_value", "1"),
    ]
    # A scan task returns a node that exists, each time it runs.
    again = package.run(
        "convert_init",
        {"dataset_folder": str(dataset), "parameters": {"raw_path": raw, "plate_name": "plate"}},
    )
    assert again == scan
    unit = scan["changesets"][2]
    well = node(dataset, "plate.zarr/A/1")
    image = package.run(
        "convert_compute",
        {
            "primary": {
                "name": "unit",
                "node": node(dataset, "plate.zarr/A/1", id="unit/0", value=unit["value"]),
            },
            "secondary": {"well": well},
            "parameters": {},
        },
    )["changesets"][0]
    assert (image["type"], image["path"], image["name"]) == ("add_image", "plate.zarr/A/1/0", "0")
    image = node(dataset, image["path"])
    label, rois = package.run(
        "segment",
        {"primary": {"name": "image", "node": image}, "parameters": {"label_name": "nuclei"}},
    )["changesets"]
    assert label["path"] == "plate.zarr/A/1/0/labels/nuclei"
    labels = zarr.open_array(dataset / label["path"] / "0", mode="r")[:]
    assert 3 <= labels.max() <= 12
    # The box of each object, as a masking ROI table of ngio (read by ngio in
    # tests/test_valid_ome_zarr.py): in micrometres, 0.65 um a pixel.
    assert (rois["type"], rois["path"]) == ("add_table", "plate.zarr/A/1/0/tables/nuclei_ROI_table")
    table = zarr.open_group(dataset / rois["path"], mode="r")
    assert table.attrs["type"] == "masking_roi_table"
    assert table.attrs["region"] == {"path": "../labels/nuclei"}
    assert list(table["var/_index/values"][:]) == [
        "x_micrometer",
        "y_micrometer",
        "z_micrometer",
        "len_x_micrometer",
        "len_y_micrometer",
        "len_z_micrometer",
    ]
    names = [int(one) for one in table["obs/label/values"][:]]
    assert names == list(range(1, int(labels.max()) + 1))
    boxes = table["X"][:]
    for one, (x, y, _, width, height, _) in zip(names, boxes, strict=True):
        ys, xs = np.nonzero(labels == one)
        assert (x, y) == pytest.approx((xs.min() * 0.65, ys.min() * 0.65))
        assert (width, height) == pytest.approx(
            ((xs.max() - xs.min() + 1) * 0.65, (ys.max() - ys.min() + 1) * 0.65)
        )
    table = package.run(
        "measure",
        {
            "primary": {"name": "image", "node": image},
            "secondary": {"label": node(dataset, label["path"])},
            "parameters": {"table_name": "nuclei"},
        },
    )["changesets"][0]
    joined = package.run(
        "well_table",
        {
            "primary": {"name": "well", "node": well},
            "secondary": {"tables": [node(dataset, table["path"])]},
            "parameters": {"table_name": "well"},
        },
    )["changesets"][0]
    assert joined["path"] == "plate.zarr/A/1/tables/well"
    columns = zarr.open_group(dataset / joined["path"], mode="r")
    assert len(columns["area"][:]) == labels.max() and np.all(columns["image"][:] == 0)


def test_a_sharded_image(dataset, tmp_path):
    """``shards`` puts the chunks of a level in one file. A viewer reads the index at
    the end of that file, with a range of bytes: the UI tests draw such an image."""
    raw = str(tmp_path / "raw")
    scan = package.run(
        "convert_init",
        {"dataset_folder": str(dataset), "parameters": {"raw_path": raw, "plate_name": "plate"}},
    )
    unit = scan["changesets"][2]
    package.run(
        "convert_compute",
        {
            "primary": {
                "name": "unit",
                "node": node(dataset, "plate.zarr/A/1", id="unit/0", value=unit["value"]),
            },
            "secondary": {"well": node(dataset, "plate.zarr/A/1")},
            "parameters": {"shards": True},
        },
    )
    level = dataset / "plate.zarr/A/1/0/0"
    codecs = json.loads((level / "zarr.json").read_text())["codecs"]
    assert [codec["name"] for codec in codecs] == ["sharding_indexed"]
    assert codecs[0]["configuration"]["chunk_shape"] == [64, 64]
    # Four chunks of 64 by 64, in the one file of the level.
    files = [str(one.relative_to(level)) for one in sorted(level.rglob("*")) if one.is_file()]
    assert files == ["c/0/0", "zarr.json"]
    pixels = zarr.open_array(level, mode="r")[:]
    assert pixels.shape == (128, 128)
    assert np.array_equal(pixels, np.load(unit["value"]["file"]))


def test_the_checks_of_the_library(dataset):
    with pytest.raises(ValueError, match="raw_path"):  # T4
        package.run("convert_init", {"dataset_folder": str(dataset), "parameters": {}})
    # A list names the new node: the task ends with an error and changes nothing.
    image = dataset / "plate.zarr/A/1/0"
    zarr.open_group(
        str(image / "labels"), mode="w", zarr_format=3, attributes={"ome": {"labels": ["nuclei"]}}
    )
    with pytest.raises(NodeExists):
        package.run(
            "segment",
            {
                "primary": {"name": "image", "node": node(dataset, "plate.zarr/A/1/0")},
                "parameters": {"label_name": "nuclei"},
            },
        )


def test_x1_a_raw_folder_that_does_not_exist(tmp_path):
    folder = tmp_path / "screen"
    folder.mkdir()
    scan_input = {
        "dataset_folder": str(folder),
        "parameters": {"raw_path": str(tmp_path / "nothing"), "plate_name": "p"},
    }
    with pytest.raises(ValueError, match=r"the raw folder .*nothing does not exist"):
        package.run("convert_init", scan_input)
    assert list(folder.iterdir()) == []


@pytest.mark.parametrize("parameters", [{"threshold": 2}, {"threshold": 0}, {"min_size": -1}])
def test_x3_the_limits_of_segment_are_in_its_schema(dataset, parameters):
    schema = package.manifest().tasks[1].parameters["properties"]
    assert schema["threshold"]["exclusiveMinimum"] == 0
    assert schema["threshold"]["exclusiveMaximum"] == 1 and schema["min_size"]["minimum"] == 0
    task_input = {
        "primary": {"name": "image", "node": node(dataset, "plate.zarr/A/1/0")},
        "parameters": {"label_name": "nuclei"} | parameters,
    }
    with pytest.raises(ParametersNotValid, match="the parameters of segment: "):
        package.run("segment", task_input)


def test_the_command(dataset, tmp_path):
    files = tmp_path / "in.json", tmp_path / "out.json"
    files[0].write_text(
        json.dumps(
            {
                "dataset_folder": str(dataset),
                "parameters": {"raw_path": str(tmp_path), "plate_name": "p"},
            }
        )
    )
    command = [str(Path(sys.executable).with_name("example-tasks"))]
    subprocess.run([*command, "convert_init", *map(str, files)], check=True)
    assert len(json.loads(files[1].read_text())["changesets"]) == 1
    files[0].write_text(json.dumps({"dataset_folder": str(dataset), "parameters": {"bad": 1}}))
    failed = subprocess.run(
        [*command, "convert_init", *map(str, files)], capture_output=True, text=True, check=False
    )
    assert failed.returncode == 1 and failed.stderr.strip().splitlines()[-1].startswith(
        "ParametersNotValid: the parameters of convert_init: raw_path: Field required"
    )
