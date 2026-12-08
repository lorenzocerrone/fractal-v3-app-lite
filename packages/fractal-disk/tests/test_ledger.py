"""The ledger file, D4 to D7 of docs/bugs.md. Every folder is below ``tmp_path``."""

import json

import pytest
from fractal_disk import files
from fractal_disk import ledger as ledger_module
from fractal_disk.ledger import Ledger, LedgerWriter, ledger_file
from fractal_spec.models.ledger.common import NodeLine, StateLine

H1, H2, JOB = "1" * 64, "2" * 64, "a" * 64


def node_line(hash_: str, path: str) -> str:
    line = NodeLine(
        line="node",
        hash=hash_,
        state="data",
        job_hash=JOB,
        path=path,
        type="plate",
        name=path,
        parent={"path": "."},
        fractal={"role": "plate"},
    )
    return line.model_dump_json()


def state_line(hash_: str, state: str) -> str:
    return StateLine(line="state", hash=hash_, state=state).model_dump_json()


def write(dataset, text: str | bytes):
    file = ledger_file(dataset)
    file.parent.mkdir(parents=True, exist_ok=True)
    file.write_bytes(text if isinstance(text, bytes) else text.encode())
    return file


def test_d4_an_append_starts_on_a_new_line(tmp_path):
    """A full last line with no new line at its end: the next append does not join it."""
    file = write(tmp_path, node_line(H1, "a.zarr") + "\n" + node_line(H2, "b.zarr"))
    assert set(Ledger.read(tmp_path).nodes) == {H1, H2}
    LedgerWriter(tmp_path).state(H1, "no_data")
    ledger = Ledger.read(tmp_path)
    assert set(ledger.nodes) == {H1, H2} and ledger.state[H1] == "no_data"
    lines = file.read_text().splitlines()
    assert len(lines) == 3 and all(json.loads(line) for line in lines)
    assert file.read_text().endswith("\n")


@pytest.mark.parametrize("bad", [b'{"x":1}', b"[]", b"3", b"\xff\xfe\x00", b'{"line":"other"}'])
def test_d5_a_line_that_is_no_ledger_line_is_an_error_with_a_text(tmp_path, bad):
    write(tmp_path, node_line(H1, "a.zarr").encode() + b"\n" + bad + b"\n")
    for read in (Ledger.read, LedgerWriter):
        with pytest.raises(ledger_module.LedgerNotValid, match=r"line 2 .*repair-ledger"):
            read(tmp_path)


def test_d6_a_damaged_line_in_the_middle_is_not_skipped(tmp_path):
    text = node_line(H1, "a.zarr") + '\n{"line": "sta\n' + node_line(H2, "b.zarr") + "\n"
    file = write(tmp_path, text)
    with pytest.raises(ledger_module.LedgerNotValid, match="line 2 "):
        Ledger.read(tmp_path)
    # Two lines that the bug D4 joined are such a line too.
    write(tmp_path, node_line(H1, "a.zarr") + state_line(H1, "gone") + "\n")
    with pytest.raises(ledger_module.LedgerNotValid, match="line 1 "):
        LedgerWriter(tmp_path)
    assert file.read_text() == node_line(H1, "a.zarr") + state_line(H1, "gone") + "\n"


def test_d7_a_cut_last_line_is_ignored_and_removed_through_a_rename(tmp_path):
    whole = node_line(H1, "a.zarr") + "\n"
    file = write(tmp_path, whole + node_line(H2, "b.zarr")[:40])
    assert set(Ledger.read(tmp_path).nodes) == {H1}  # a reader ignores it
    assert file.read_text() != whole  # and changes nothing
    replaced = []
    replace = ledger_module.os.replace
    ledger_module.os.replace = lambda old, new: (replaced.append((old, new)), replace(old, new))
    try:
        writer = LedgerWriter(tmp_path)
    finally:
        ledger_module.os.replace = replace
    assert file.read_text() == whole and [str(new) for _, new in replaced] == [str(file)]
    assert [one.name for one in file.parent.iterdir()] == ["ledger.jsonl"]
    writer.state(H1, "no_data")
    assert file.read_text() == whole + state_line(H1, "no_data") + "\n"


def test_d7_an_append_is_synced(tmp_path, monkeypatch):
    synced = []
    fsync = ledger_module.os.fsync
    monkeypatch.setattr(ledger_module.os, "fsync", lambda file: (synced.append(file), fsync(file)))
    writer = LedgerWriter(tmp_path)
    writer.write(
        NodeLine.model_validate_json(node_line(H1, "a.zarr")),
        NodeLine.model_validate_json(node_line(H2, "b.zarr")),
    )
    assert len(synced) == 1  # one sync for the lines of one call
    writer.state(H1, "no_data")
    assert len(synced) == 2


def test_d7_a_kill_in_the_middle_of_a_line_loses_no_earlier_line(tmp_path):
    writer = LedgerWriter(tmp_path)
    writer.write(NodeLine.model_validate_json(node_line(H1, "a.zarr")))
    whole = writer.file.read_text()
    for cut in (1, 40, len(node_line(H2, "b.zarr"))):  # the last one lacks its new line
        writer.file.write_text(whole + node_line(H2, "b.zarr")[:cut])
        after = LedgerWriter(tmp_path)
        after.state(H1, "no_data")
        assert H1 in after.ledger.nodes and after.ledger.state[H1] == "no_data"
        assert Ledger.read(tmp_path).state[H1] == "no_data"


def test_a_write_through_a_rename(tmp_path, monkeypatch):
    file = tmp_path / "folder" / "result.json"
    files.write_text(file, "old")
    assert file.read_text() == "old"
    assert [one.name for one in file.parent.iterdir()] == ["result.json"]

    def stop(old, new):
        raise OSError("the disk is full")

    monkeypatch.setattr(files.os, "replace", stop)
    with pytest.raises(OSError, match="the disk is full"):
        files.write_text(file, "new")
    assert file.read_text() == "old"  # a write that stops leaves the old file whole


def test_the_repair_moves_each_line_that_is_not_valid(tmp_path):
    good = [node_line(H1, "a.zarr"), node_line(H2, "b.zarr"), state_line(H1, "no_data")]
    bad = ['{"x":1}', '{"line": "sta', node_line(H1, "c.zarr") + state_line(H2, "gone")]
    text = "\n".join([good[0], bad[0], good[1], bad[1], bad[2], good[2]]) + "\n"
    file = write(tmp_path, text)
    assert ledger_module.repair_ledger(tmp_path) == [2, 4, 5]
    assert file.read_text().splitlines() == good
    rejected = file.with_name("ledger.rejected.jsonl")
    assert rejected.read_text().splitlines() == bad
    ledger = Ledger.read(tmp_path)
    assert set(ledger.nodes) == {H1, H2} and ledger.state[H1] == "no_data"
    # A ledger with no such line stays as it is.
    assert ledger_module.repair_ledger(tmp_path) == []
    assert file.read_text().splitlines() == good and rejected.read_text().splitlines() == bad
