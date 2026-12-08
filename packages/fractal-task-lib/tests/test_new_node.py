"""The folder of a new node, T1 of docs/bugs.md: a task creates nodes only, so the
library removes nothing but what a stopped job left at the place of the new node.

Every folder is below ``tmp_path``.
"""

import json
from pathlib import Path

import pytest
from fractal_disk import v05
from fractal_task_lib import Node, NodeExists, add_image, add_label, add_plate, add_table, add_well

IMAGE = "plate.zarr/A/1/0"


def group(folder: Path, attributes: dict) -> None:
    folder.mkdir(parents=True, exist_ok=True)
    document = {"zarr_format": 3, "node_type": "group", "attributes": attributes}
    (folder / "zarr.json").write_text(json.dumps(document))


def node(dataset: Path, path: str) -> Node:
    return Node(path=path, absolute_path=str(dataset / path), dataset_folder=str(dataset))


@pytest.fixture
def dataset(tmp_path):
    """One plate with one well, two images, and one label of the first image."""
    folder = tmp_path / "screen"
    v05.write_dataset_document(folder, "screen")
    group(folder / "plate.zarr", {"ome": {"plate": {"wells": [{"path": "A/1"}]}}})
    v05.list_node(folder, "plate", "dataset", ".", "plate.zarr", "plate")
    group(folder / "plate.zarr/A/1", {"ome": {"well": {"images": [{"path": "0"}, {"path": "1"}]}}})
    for image in ("0", "1"):
        group(folder / f"plate.zarr/A/1/{image}", {"ome": {"multiscales": [{}]}})
    group(folder / IMAGE / "labels", {"ome": {"labels": ["old"]}})
    group(folder / IMAGE / "labels/old", {"ome": {"multiscales": [{}], "image-label": {}}})
    return folder


def folders(dataset: Path) -> set[str]:
    return {file.parent.relative_to(dataset).as_posix() for file in dataset.rglob("zarr.json")}


@pytest.mark.parametrize("name", ["..", "../../1", ".", "", "a/b", "../old", "x\x00", "a\nb"])
def test_t1_the_name_of_a_new_node_removes_nothing(dataset, name):
    before = folders(dataset)
    for add in (add_label, add_table):
        with pytest.raises(ValueError, match="not a name"):
            add(node(dataset, IMAGE), name, output="out")
    assert folders(dataset) == before


@pytest.mark.parametrize("row, column", [("..", "1"), ("A", ".."), ("A/1", "0"), ("", "1")])
def test_t1_the_row_and_the_column_of_a_well(dataset, row, column):
    before = folders(dataset)
    with pytest.raises(ValueError, match="not a name"):
        add_well(node(dataset, "plate.zarr"), row, column)
    assert folders(dataset) == before


@pytest.mark.parametrize("path", [IMAGE, "plate.zarr/A/1/0/inner.zarr", ".", "../x", "./p.zarr"])
def test_t1_the_free_path_of_a_plate(dataset, path):
    before = folders(dataset)
    (dataset / IMAGE / "inner.zarr").mkdir()
    with pytest.raises(ValueError):
        add_plate(node(dataset, "."), "p", path)
    assert folders(dataset) == before and (dataset / IMAGE / "inner.zarr").is_dir()


def test_what_a_stopped_job_left_is_removed(dataset):
    left = dataset / IMAGE / "labels/nuclei"
    group(left, {"ome": {"multiscales": [{}], "image-label": {}}})
    (left / "half").write_text("data of a job that stopped")
    before = folders(dataset)
    label = add_label(node(dataset, IMAGE), "nuclei", output="label")
    assert label.path == f"{IMAGE}/labels/nuclei" and not left.exists()
    assert folders(dataset) == before - {f"{IMAGE}/labels/nuclei"}
    plate = add_plate(node(dataset, "."), "second", output="plate")
    assert plate.path == "second.zarr" and plate.changeset["parent"] == {"path": "."}


def test_a_table_that_the_task_wrote_inside_its_new_image(dataset):
    """A library that writes an image can write a table of the image and the list of
    its tables too. The table is a new node: the folder stays, and the name leaves
    the list, since the apply lists it."""
    image = add_image(node(dataset, "plate.zarr/A/1"), "2")
    group(image.folder, {"ome": {"multiscales": [{}]}})
    group(image.folder / "tables", {"tables": ["rois", "other"]})
    group(image.folder / "tables/rois", {"type": "roi_table"})
    (image.folder / "tables/rois/table.csv").write_text("the data of the table")
    table = add_table(image, "rois", written=True)
    assert table.path == "plate.zarr/A/1/2/tables/rois" and not table.exists
    assert table.changeset["type"] == "add_table"
    assert table.changeset["parent"] == {"path": "plate.zarr/A/1/2"}
    assert (table.folder / "table.csv").read_text() == "the data of the table"
    assert json.loads((image.folder / "tables/zarr.json").read_text())["attributes"] == {
        "tables": ["other"]
    }
    # A second time gives the same node: the name is in no list.
    assert add_table(image, "rois", written=True).changeset == table.changeset


def test_a_node_that_the_task_wrote_is_inside_a_new_node_of_the_task(dataset):
    before = folders(dataset)
    lists = (dataset / IMAGE / "labels/zarr.json").read_text()
    # A node of the task input is not a new node of this task: its list is of the apply.
    with pytest.raises(ValueError, match="inside a new node of this task"):
        add_label(node(dataset, IMAGE), "old", written=True)
    image = add_image(node(dataset, "plate.zarr/A/1"), "2")
    with pytest.raises(ValueError, match="is not on disk"):
        add_table(image, "absent", written=True)
    with pytest.raises(ValueError, match="not a name"):
        add_table(image, "../../0/labels/old", written=True)
    assert folders(dataset) == before
    assert (dataset / IMAGE / "labels/zarr.json").read_text() == lists


def test_t8_a_table_of_an_image_and_of_a_well_reads_the_list_of_its_parent(dataset):
    for parent in (IMAGE, "plate.zarr/A/1"):
        group(dataset / parent / "tables", {"tables": ["listed"]})
        with pytest.raises(NodeExists):
            add_table(node(dataset, parent), "listed")
        assert add_table(node(dataset, parent), "new").path == f"{parent}/tables/new"
