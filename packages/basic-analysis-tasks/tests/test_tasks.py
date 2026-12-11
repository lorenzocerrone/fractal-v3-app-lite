"""Each task runs with no framework, from a hand-written task input, on a small image
that ngio writes."""

import json
import subprocess
import sys
from pathlib import Path

import ngio
import numpy as np
import pandas as pd
import pytest
from basic_analysis_tasks import package
from fractal_task_lib import NodeExists, ParametersNotValid
from ngio.tables import GenericTable, open_table, write_table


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
    assert [task.name for task in manifest.tasks] == [
        "threshold_segmentation",
        "measure_features",
        "plate_table",
        "classify",
    ]
    schema = manifest.tasks[0].parameters
    assert schema["properties"]["channel"]["$ref"] == "#/$defs/Channel"
    assert schema["$defs"]["Channel"]["additionalProperties"] is False
    assert schema["required"] == ["label_name"]


def test_each_parameter_has_a_description():
    """The page shows the description under the field of each parameter, and an agent
    reads it in the manifest: each parameter has one, and each field of a model too."""
    for task in package.manifest().tasks:
        schema = task.parameters
        models = schema.get("$defs", {}).values()
        for properties in [schema["properties"], *(model["properties"] for model in models)]:
            for name, one in properties.items():
                assert one.get("description"), f"{task.name}: {name} has no description"
    segmentation = package.manifest().tasks[0].parameters["properties"]
    assert segmentation["min_size"]["unit"] == "pixels"
    # A description beside a $ref and beside an anyOf with null, where the page reads it.
    assert segmentation["channel"]["$ref"] and "label" in segmentation["channel"]["description"]
    assert segmentation["threshold"]["anyOf"] and "Otsu" in segmentation["threshold"]["description"]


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


# The table of a plate ------------------------------------------------------------

# Two wells, the second with two images: (row, column, image, number of objects).
IMAGES = [("A", "01", "0", 3), ("B", "03", "0", 2), ("B", "03", "1", 1)]


@pytest.fixture
def plate(tmp_path):
    """A dataset folder with a plate of 0.5: each image has its objects, segmented and
    measured by the two tasks above."""
    folder = tmp_path / "screen"
    ngio.create_empty_plate(
        folder / "plate.zarr",
        name="plate",
        images=[ngio.ImageInWellPath(row=r, column=c, path=i) for r, c, i, _ in IMAGES],
        ngff_version="0.5",
    )
    for row, column, image, count in IMAGES:
        path = f"plate.zarr/{row}/{column}/{image}"
        data = blobs((64, 64), [(10 + 15 * k, 10 + 15 * k) for k in range(count)], 1000)
        ngio.create_ome_zarr_from_array(
            folder / path,
            data,
            pixelsize=0.5,
            channels_meta=["DAPI"],
            levels=1,
            ngff_version="0.5",
            consolidation_mode="auto",
        )
        image_node = {"name": "image", "node": node(folder, path)}
        package.run(
            "threshold_segmentation",
            {"primary": image_node, "parameters": {"label_name": "nuclei", "min_size": 4}},
        )
        package.run(
            "measure_features",
            {
                "primary": image_node,
                "secondary": {"label": node(folder, f"{path}/labels/nuclei")},
                "parameters": {"table_name": "features"},
            },
        )
    return folder


def join(folder, tables, name="plate_features"):
    return package.run(
        "plate_table",
        {
            "primary": {"name": "plate", "node": node(folder, "plate.zarr")},
            "secondary": {"tables": [node(folder, path) for path in tables]},
            "parameters": {"table_name": name},
        },
    )


def image_tables():
    return [f"plate.zarr/{r}/{c}/{i}/tables/features" for r, c, i, _ in IMAGES]


def test_the_table_of_a_plate(plate):
    output = join(plate, image_tables())
    assert output["warnings"] == []
    assert [(one["type"], one["path"]) for one in output["changesets"]] == [
        ("add_table", "plate.zarr/tables/plate_features")
    ]
    folder = plate / "plate.zarr" / "tables" / "plate_features"
    attributes = json.loads((folder / "zarr.json").read_text())["attributes"]
    # A feature table of ngio, in Parquet, that belongs to no image.
    assert attributes["type"] == "feature_table"
    assert attributes["backend"] == "parquet"
    assert attributes["index_key"] == "label"
    assert "region" not in attributes
    assert (folder / "table.parquet").is_file()
    # The plate-location columns and the label first, then the features. ngio writes
    # the index, the label, before the other columns.
    frame = open_table(folder, mode="r").dataframe.reset_index()
    assert list(frame.columns[:4]) == ["label", "row", "column", "path_in_well"]
    assert "area" in frame.columns and "DAPI_intensity_mean" in frame.columns
    places = list(
        zip(frame["row"], frame["column"], frame["path_in_well"], frame["label"], strict=True)
    )
    assert places == [
        ("A", 1, "0", 1),
        ("A", 1, "0", 2),
        ("A", 1, "0", 3),
        ("B", 3, "0", 1),
        ("B", 3, "0", 2),
        ("B", 3, "1", 1),
    ]
    # The values are those of the image tables.
    first = open_table(plate / image_tables()[0], mode="r").dataframe
    assert list(frame["area"][:3]) == list(first["area"])
    # The task wrote the node, and no list: the apply lists the table.
    assert not (plate / "plate.zarr" / "tables" / "zarr.json").exists()


def test_a_table_that_is_not_a_feature_table_or_not_of_the_plate(plate):
    image = plate / "plate.zarr/A/01/0"
    write_table(image / "tables" / "other", GenericTable(pd.DataFrame({"x": [1.0]})))
    with pytest.raises(ValueError, match="is a generic_table, not a feature table"):
        join(plate, ["plate.zarr/A/01/0/tables/other"])
    with pytest.raises(ValueError, match="is not a table of an image of the plate"):
        join(plate, ["plate.zarr/tables/other"])
    with pytest.raises(ValueError, match="no feature table"):
        join(plate, [])


# The classification ----------------------------------------------------------------


def classify(dataset, **parameters):
    return package.run(
        "classify",
        {
            "primary": {"name": "image", "node": node(dataset, "image.zarr")},
            "secondary": {"table": node(dataset, "image.zarr/tables/features")},
            "parameters": {"table_name": "classified", **parameters},
        },
    )


def test_a_classification_by_a_threshold(dataset):
    segment(dataset, min_size=4)
    measure(dataset)
    features = open_table(dataset / "image.zarr/tables/features", mode="r").dataframe
    middle = float(features["area"].median())
    output = classify(dataset, column="area", threshold=middle)
    assert [(one["type"], one["path"]) for one in output["changesets"]] == [
        ("add_table", "image.zarr/tables/classified")
    ]
    folder = dataset / "image.zarr/tables/classified"
    classified = open_table(folder, mode="r")
    assert classified.table_type() == "feature_table"
    frame = classified.dataframe
    # The features as they were, and the class.
    assert list(frame.index) == list(features.index)
    assert (frame["area"] == features["area"]).all()
    expected = ["high" if area > middle else "low" for area in features["area"]]
    assert list(frame["class"]) == expected
    # The source table is not changed.
    assert "class" not in open_table(dataset / "image.zarr/tables/features", mode="r").dataframe


def test_a_column_that_is_absent(dataset):
    segment(dataset, min_size=4)
    measure(dataset)
    with pytest.raises(ValueError, match="has no column 'size'"):
        classify(dataset, column="size", threshold=1.0)
