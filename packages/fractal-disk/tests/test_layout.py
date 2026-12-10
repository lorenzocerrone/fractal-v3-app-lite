"""The layout of a dataset on disk, behind one interface: a version that the disk
side does not read is refused before any write (S5 of docs/bugs.md)."""

import pytest
from fractal_disk import v05
from fractal_disk.errors import Refused
from fractal_disk.layout import LAYOUTS, dataset_documents, layout_of, layout_of_folder


def test_each_version_has_its_layout():
    assert layout_of("0.5") is v05
    assert list(LAYOUTS) == ["0.5"] and LAYOUTS["0.5"] is v05
    assert v05.VERSION == "0.5"
    with pytest.raises(Refused, match=r"this sync is for OME-Zarr 0\.5, not 1\.0"):
        layout_of("1.0", "sync")
    with pytest.raises(Refused, match=r"this disk side is for OME-Zarr 0\.5, not 0\.4"):
        layout_of("0.4")


def test_the_layout_of_a_folder_is_the_one_of_its_document(tmp_path):
    assert layout_of_folder(tmp_path) is None
    (tmp_path / v05.DATASET_DOCUMENT).mkdir()  # a folder is no document
    assert layout_of_folder(tmp_path) is None
    (tmp_path / v05.DATASET_DOCUMENT).rmdir()
    (tmp_path / v05.DATASET_DOCUMENT).write_text("{}")
    assert layout_of_folder(tmp_path) is v05
    assert dataset_documents() == {v05.DATASET_DOCUMENT}
