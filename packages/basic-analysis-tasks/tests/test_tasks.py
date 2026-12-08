"""Each task runs with no framework, from a hand-written task input, on a small image
that ngio writes."""

import json
import subprocess
import sys
from pathlib import Path

import ngio
import numpy as np
import pytest
from basic_analysis_tasks import package
from fractal_task_lib import NodeExists, ParametersNotValid
from ngio.tables import open_table


def node(dataset, path, **more):
    return {
        "path": path,
        "dataset_folder": str(dataset),
        "absolute_path": str(dataset / path),
        **more,
    }


def blobs(shape, centres, value):
    grid = np.indices(shape)
    data = np.full(shape, 100, dtype="uint16")
    for centre in centres:
        near = sum((axis - at) ** 2 for axis, at in zip(grid, centre, strict=True)) <= 9
        data[near] = value
    return data


CENTRES_3D = [(4, 10, 10), (4, 30, 40), (4, 50, 20)]


@pytest.fixture(params=["3d", "2d"])
def dataset(tmp_path, request):
    """A dataset folder with one image of two channels: three bright objects in the
    first channel, and a flat second channel."""
    folder = tmp_path / "screen"
    if request.param == "3d":
        first = blobs((8, 64, 64), CENTRES_3D, 1000)
        axes, more = "czyx", {"z_spacing": 2.0}
    else:
        first = blobs((64, 64), [centre[1:] for centre in CENTRES_3D], 1000)
        axes, more = "cyx", {}
    ngio.create_ome_zarr_from_array(
        folder / "image.zarr",
        np.stack([first, np.full_like(first, 7)]),
        pixelsize=0.5,
        axes_names=axes,
        channels_meta=["DAPI", "GFP"],
        levels=2,
        ngff_version="0.5",
        consolidation_mode="auto",
        **more,
    )
    return folder


def segment(dataset, **parameters):
    return package.run(
        "threshold_segmentation",
        {
            "primary": {"name": "image", "node": node(dataset, "image.zarr")},
            "parameters": {"label_name": "nuclei", **parameters},
        },
    )


def measure(dataset, **parameters):
    return package.run(
        "measure_features",
        {
            "primary": {"name": "image", "node": node(dataset, "image.zarr")},
            "secondary": {"label": node(dataset, "image.zarr/labels/nuclei")},
            "parameters": {"table_name": "features", **parameters},
        },
    )


def test_the_manifest_holds_a_nested_parameter():
    manifest = package.manifest()
    assert [task.name for task in manifest.tasks] == ["threshold_segmentation", "measure_features"]
    schema = manifest.tasks[0].parameters
    assert schema["properties"]["channel"]["$ref"] == "#/$defs/Channel"
    assert schema["$defs"]["Channel"]["additionalProperties"] is False
    assert schema["required"] == ["label_name"]


def test_a_segmentation_and_a_measurement(dataset):
    image = dataset / "image.zarr"
    before = (image / "zarr.json").read_text()
    output = segment(dataset, channel={"label": "DAPI"}, min_size=4)
    assert output["warnings"] == []
    assert [(one["type"], one["path"]) for one in output["changesets"]] == [
        ("add_label", "image.zarr/labels/nuclei")
    ]
    # The task wrote the node, and no list: the apply lists the label.
    assert not (image / "labels" / "zarr.json").exists()
    assert (image / "zarr.json").read_text() == before
    label = ngio.open_label(image / "labels" / "nuclei", mode="r")
    source = ngio.open_ome_zarr_container(image, mode="r").get_image()
    assert label.shape == source.shape[1:] and label.pixel_size == source.pixel_size
    assert sorted(np.unique(label.get_as_numpy())) == [0, 1, 2, 3]

    output = measure(dataset)
    assert [(one["type"], one["path"]) for one in output["changesets"]] == [
        ("add_table", "image.zarr/tables/features")
    ]
    assert not (image / "tables" / "zarr.json").exists()
    table = open_table(image / "tables" / "features", mode="r")
    assert table.table_type() == "feature_table"
    frame = table.dataframe
    assert list(frame.index) == [1, 2, 3]
    assert set(frame["DAPI_intensity_mean"]) == {1000.0} and set(frame["GFP_intensity_max"]) == {7}
    # The place of an object is in the units of the image.
    assert sorted(round(float(x)) for x in frame["centroid_x"]) == [5, 10, 20]
    if source.has_axis("z"):
        assert set(frame["centroid_z"]) == {8.0}


def test_the_threshold_and_the_smallest_size(dataset):
    assert segment(dataset, threshold=5000)["warnings"] == ["no object above 5000 in image.zarr"]


def test_a_second_channel_by_its_index_and_a_channel_that_is_absent(dataset):
    # The second channel is flat: no object.
    assert len(segment(dataset, channel={"index": 1})["warnings"]) == 1
    for channel in ({"label": "absent"}, {"index": 2}):
        with pytest.raises(ValueError, match="no channel"):
            segment(dataset, channel=channel)


@pytest.mark.parametrize(
    "parameters",
    [
        {"channel": {"label": "DAPI", "index": 0}},
        {"channel": {}},
        {"channel": {"index": "0"}},
        {"channel": {"name": "DAPI"}},
        {"threshold": "1"},
        {"connectivity": 4},
    ],
)
def test_a_parameter_that_the_schema_refuses(dataset, parameters):
    with pytest.raises(ParametersNotValid):
        segment(dataset, **parameters)
    assert not (dataset / "image.zarr" / "labels").exists()


def test_a_label_that_a_list_names_exists(dataset):
    """A list names the label when the apply has listed it: the task changes nothing."""
    segment(dataset)
    labels = dataset / "image.zarr" / "labels"
    listing = {"zarr_format": 3, "node_type": "group"}
    listing["attributes"] = {"ome": {"version": "0.5", "labels": ["nuclei"]}}
    (labels / "zarr.json").write_text(json.dumps(listing))
    with pytest.raises(NodeExists):
        segment(dataset)
    # With the list, the container of ngio reads the label of the task.
    assert ngio.open_ome_zarr_container(dataset / "image.zarr").list_labels() == ["nuclei"]


def test_the_command(dataset, tmp_path):
    command = Path(sys.executable).with_name("basic-analysis-tasks")
    task_input = {
        "primary": {"name": "image", "node": node(dataset, "image.zarr")},
        "parameters": {"label_name": "nuclei"},
    }
    (tmp_path / "in.json").write_text(json.dumps(task_input))
    subprocess.run(
        [command, "threshold_segmentation", tmp_path / "in.json", tmp_path / "out.json"],
        check=True,
    )
    output = json.loads((tmp_path / "out.json").read_text())
    assert output["changesets"][0]["path"] == "image.zarr/labels/nuclei"
