"""The safe path of ``fractal_disk.v05``: D1, D2, D9 and D10 of docs/bugs.md.

Every folder is below ``tmp_path``. "Outside the dataset" is a folder beside it.
"""

import json
from pathlib import Path

import pytest
from fractal_disk import v05


def group(folder: Path, **ome) -> None:
    folder.mkdir(parents=True, exist_ok=True)
    document = {"zarr_format": 3, "node_type": "group", "attributes": {"ome": ome}}
    (folder / "zarr.json").write_text(json.dumps(document))


@pytest.fixture
def dataset(tmp_path):
    folder = tmp_path / "screen"
    v05.write_dataset_document(folder, "screen")
    (folder / "fractal").mkdir()
    (folder / "fractal" / "ledger.jsonl").write_text("")
    return folder


@pytest.fixture
def outside(tmp_path, dataset):
    """A folder beside the dataset, and a link to it in the dataset."""
    folder = tmp_path / "outside"
    group(folder / "precious", version="0.5", plate={})
    (dataset / "link").symlink_to(folder, target_is_directory=True)
    return folder


@pytest.mark.parametrize("path", ["fractal", "Fractal", "FRACTAL/ledger.jsonl", "./Fractal"])
def test_d1_the_folder_fractal_in_any_case_is_no_node(dataset, path):
    with pytest.raises(ValueError, match="not the path of a node"):
        v05.remove_folder(dataset, path)
    assert (dataset / "fractal" / "ledger.jsonl").exists()


def test_d2_a_link_out_of_the_dataset_is_refused(dataset, outside):
    before = (outside / "precious" / "zarr.json").read_text()
    for path in ("link", "link/precious"):
        with pytest.raises(ValueError, match="not the path of a node"):
            v05.remove_folder(dataset, path)
    with pytest.raises(ValueError, match="not the path of a node"):
        v05.write_block(dataset, "link/precious", {"hash": "0" * 64})
    with pytest.raises(ValueError, match="not the path of a node"):
        v05.read_attributes(dataset, "link/precious")
    assert (outside / "precious" / "zarr.json").read_text() == before


def test_d2_a_link_to_the_folder_fractal_is_refused(dataset):
    (dataset / "alias").symlink_to(dataset / "fractal", target_is_directory=True)
    with pytest.raises(ValueError, match="not the path of a node"):
        v05.remove_folder(dataset, "alias")
    assert (dataset / "fractal" / "ledger.jsonl").exists()


def test_the_safe_path_is_the_normal_form(dataset):
    for path in ("p2.zarr", "./p2.zarr", "x/../p2.zarr", "p2.zarr/", "p2.zarr//"):
        assert v05.safe(dataset, path) == "p2.zarr"
    for path in ("/etc", "..", "../screen2", "a/../../b"):
        with pytest.raises(ValueError):
            v05.safe(dataset, path)


def test_d9_a_root_node_is_inside_no_node(dataset):
    group(dataset / "plate.zarr", version="0.5", plate={})
    group(dataset / "plate.zarr/A/1", version="0.5", well={})
    group(dataset / "plate.zarr/A/1/0", version="0.5", multiscales=[{}])
    inner = "plate.zarr/A/1/0/inner.zarr"
    group(dataset / inner, version="0.5", plate={})
    why = v05.check_rule(dataset, "plate", "dataset", ".", inner, "inner")
    assert why is not None and "inside the node plate.zarr" in why
    assert v05.check_rule(dataset, "plate", "dataset", ".", "plate.zarr", "plate") is None


def test_d10_a_name_that_starts_with_fractal_is_a_node(dataset):
    group(dataset / "fractal_plate.zarr", version="0.5", plate={})
    path = "fractal_plate.zarr"
    assert v05.check_rule(dataset, "plate", "dataset", ".", path, "fractal_plate") is None
