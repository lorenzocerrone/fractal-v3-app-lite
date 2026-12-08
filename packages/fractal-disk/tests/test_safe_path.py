"""The safe path of ``fractal_disk.v05``: D1, D2, D9, D10 and D13 of docs/bugs.md.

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


def test_d13_a_link_inside_the_dataset_is_no_second_path(dataset):
    group(dataset / "plate.zarr", version="0.5", plate={})
    group(dataset / "plate.zarr/A/1", version="0.5", well={})
    (dataset / "alias").symlink_to(dataset / "plate.zarr", target_is_directory=True)
    (dataset / "plate.zarr/A/one").symlink_to(dataset / "plate.zarr/A/1")
    for path in ("alias", "alias/A/1", "plate.zarr/A/one"):
        with pytest.raises(ValueError, match=r"not the path of a node.*symbolic link"):
            v05.safe(dataset, path)
        with pytest.raises(ValueError, match="not the path of a node"):
            v05.remove_folder(dataset, path)
    assert (dataset / "plate.zarr/A/1/zarr.json").exists()
    assert v05.safe(dataset, "plate.zarr/A/1") == "plate.zarr/A/1"
    # A path with no folder on disk yet is the path of a new node.
    assert v05.safe(dataset, "plate.zarr/B/2/0") == "plate.zarr/B/2/0"


def test_d13_another_case_of_the_letters_is_no_second_path(dataset):
    group(dataset / "plate.zarr", version="0.5", plate={})
    group(dataset / "plate.zarr/A/1", version="0.5", well={})
    if not (dataset / "PLATE.zarr").exists():
        pytest.skip("this file system does not ignore the case of the letters")
    for path in ("PLATE.zarr", "plate.zarr/a/1", "Plate.zarr/A/1"):
        with pytest.raises(ValueError, match=r"not the path of a node.*another spelling"):
            v05.remove_folder(dataset, path)
    assert (dataset / "plate.zarr/A/1/zarr.json").exists()


def test_the_two_unicode_forms_of_a_name_are_not_refused(dataset):
    """A file system can store a name in another Unicode form than it received. The
    check of the spelling does not refuse the node for it."""
    import unicodedata

    name = unicodedata.normalize("NFC", "pl\u00e4te.zarr")
    group(dataset / name, version="0.5", plate={})
    for form in ("NFC", "NFD"):
        spelled = unicodedata.normalize(form, name)
        assert v05.safe(dataset, spelled) == spelled


def test_a_reader_reads_a_document_again_after_an_error_of_the_file_system(tmp_path, monkeypatch):
    """docs/task.md: the apply replaces the document of a list while a task reads it."""
    file = tmp_path / "zarr.json"
    file.write_text(json.dumps({"attributes": {"ome": {"version": "0.5"}}}))
    read, errors = Path.read_text, [OSError("stale file handle")]

    def read_text(self, *args, **kwargs):
        if errors:
            raise errors.pop()
        return read(self, *args, **kwargs)

    monkeypatch.setattr(Path, "read_text", read_text)
    assert v05._read(file) == {"attributes": {"ome": {"version": "0.5"}}}
    errors += [OSError("stale file handle"), OSError("stale file handle")]
    assert v05._read(file) is None  # two errors: the reader takes the document as absent
    assert v05._read(tmp_path / "absent.json") is None
