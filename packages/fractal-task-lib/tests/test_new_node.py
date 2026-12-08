"""The folder of a new node, T1 of docs/bugs.md: a task creates nodes only, so the
library removes nothing but what a stopped job left at the place of the new node.

Every folder is below ``tmp_path``.
"""

import json
from pathlib import Path

import pytest
from fractal_disk import v05
from fractal_task_lib import Node, add_label, add_plate, add_table, add_well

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
