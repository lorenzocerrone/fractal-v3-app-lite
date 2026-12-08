"""The disk side with inputs that hypothesis makes: any path, and any bytes in the
ledger file. Each input gives a result or the error of the package, never another
error, and never a path outside the dataset.
"""

import contextlib
import os
import shutil
from pathlib import Path

import pytest
from fractal_disk import v05
from fractal_disk.ledger import Ledger, LedgerNotValid, LedgerWriter, ledger_file, repair_ledger
from hypothesis import given
from hypothesis import strategies as st

from .test_ledger import H1, H2, node_line, state_line, write

PARTS = ["a", "A", "b.zarr", "B.ZARR", ".", "..", "", "fractal", "Fractal", "link", "out", "é"]
PARTS += ["é", " ", "\x00", "\n", "a b", "file", "~", "*", "-", "c:"]
paths = st.lists(st.sampled_from(PARTS) | st.text(max_size=3), max_size=6).map("/".join)
paths = paths | st.text(max_size=12)


@pytest.fixture(scope="module")
def dataset(tmp_path_factory):
    """A dataset with folders, a file, a link to a folder outside and a link inside."""
    folder = tmp_path_factory.mktemp("fuzz")
    data, outside = folder / "data", folder / "out"
    (data / "a" / "b.zarr").mkdir(parents=True)
    (data / "fractal").mkdir()
    (data / "file").write_text("")
    outside.mkdir()
    os.symlink(outside, data / "link")
    os.symlink(data / "a", data / "a" / "link")
    return data


@given(path=paths)
def test_a_safe_path_is_inside_the_dataset(dataset, path):
    try:
        clean = v05.safe(dataset, path)
    except ValueError:
        return
    parts = [] if clean == "." else clean.split("/")
    assert not clean.startswith("/") and ".." not in parts and "" not in parts
    assert not parts or parts[0].casefold() != "fractal"
    assert "\x00" not in clean
    # The folder is inside the dataset, also after each link is followed.
    real, root = os.path.realpath(dataset / clean), os.path.realpath(dataset)
    assert real == root or real.startswith(root + os.sep)
    # The normal form is its own normal form.
    assert v05.safe(dataset, clean) == clean


@given(path=paths)
def test_no_read_and_no_remove_leaves_the_dataset(dataset, path):
    marker = dataset.parent / "out" / "marker"
    marker.write_text("")
    work = dataset.parent / "copy"
    shutil.rmtree(work, ignore_errors=True)
    shutil.copytree(dataset, work, symlinks=True)
    os.unlink(work / "link")
    os.symlink(dataset.parent / "out", work / "link")
    for call in (v05.read_attributes, v05.read_block, v05.node_above, v05.remove_folder):
        with contextlib.suppress(ValueError):
            call(work, path)
    assert marker.exists() and (work / "fractal").is_dir()
    assert Path(os.path.realpath(work / "link")) == Path(os.path.realpath(dataset.parent / "out"))


GOOD = [node_line(H1, "a.zarr"), node_line(H2, "b.zarr"), state_line(H1, "no_data")]
GOOD += [state_line(H2, "gone")]
BAD = [b'{"x":1}', b"[]", b"3", b"\xff\xfe", b'{"line":"other"}', b"{", b"null", b'"text"']
lines = st.sampled_from([line.encode() for line in GOOD]) | st.sampled_from(BAD)
lines = lines | st.binary(max_size=8) | st.just(b"") | st.just(b"  ")
ledgers = st.tuples(st.lists(lines, max_size=8), st.sampled_from([b"\n", b"", b"\r\n"])).map(
    lambda found: b"\n".join(found[0]) + found[1]
)


@given(raw=ledgers | st.binary(max_size=64))
def test_any_bytes_in_the_ledger(tmp_path_factory, raw):
    folder = tmp_path_factory.mktemp("ledger")
    file = write(folder, raw)
    # A reader gives a ledger or the error that names the repair, and changes nothing.
    try:
        Ledger.read(folder)
        valid = True
    except LedgerNotValid as error:
        valid = False
        assert "repair-ledger" in str(error)
    assert file.read_bytes() == raw
    try:
        LedgerWriter(folder)
        assert valid
    except LedgerNotValid:
        assert not valid
    # The repair moves the other lines and loses none. After it, each reader works.
    moved = repair_ledger(folder)
    assert bool(moved) == (not valid)
    rejected = file.with_name("ledger.rejected.jsonl")
    assert len(rejected.read_bytes().splitlines()) >= len(moved) if moved else not rejected.exists()
    ledger = Ledger.read(folder)
    assert repair_ledger(folder) == []
    # A write after it is read again.
    writer = LedgerWriter(folder)
    known = set(ledger.state)
    for hash_ in known:
        writer.state(hash_, "gone")
    again = Ledger.read(folder)
    assert all(again.state.get(hash_) == "gone" for hash_ in known)
    assert (
        ledger_file(folder).read_bytes().endswith(b"\n") or not ledger_file(folder).stat().st_size
    )
