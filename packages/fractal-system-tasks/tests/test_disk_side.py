"""The harness and the four system tasks on a real folder, OME-Zarr 0.5, with the
tasks of ``tests/helpers/mini_tasks.py`` as real processes."""

import json
import sys
import uuid
from pathlib import Path

import pytest
from disk_jobs import (
    MINI,
    Dataset,
    converted,
    node,
    probe_job,
    segment,
    step_job,
    task,
    with_hash,
)
from fractal_disk.errors import Refused
from fractal_disk.ledger import LedgerWriter
from fractal_harness import JobFailed, run_job
from fractal_hash import DATASET_HASH
from fractal_spec.models.apply.common import ApplyInput
from fractal_spec.models.clear.common import ClearInput
from fractal_spec.models.delete.common import DeleteInput
from fractal_spec.models.sync.common import SyncInput
from fractal_spec.models.task.common import ProbeJob
from fractal_system_tasks.apply import apply
from fractal_system_tasks.cli import main, repair
from fractal_system_tasks.cli import run as run_system_task
from fractal_system_tasks.delete import clear, delete
from fractal_system_tasks.sync import sync


@pytest.fixture
def data(tmp_path):
    """A dataset after a probe, two jobs of convert and their apply."""
    return converted(tmp_path)


def test_a_new_dataset(tmp_path):
    data = Dataset(tmp_path)
    result = data.sync()
    assert [one.hash for one in result.records] == [DATASET_HASH]
    assert json.loads((data.folder / "fractal_dataset.json").read_text())["fractal"]["nodes"] == []


def test_the_probe_and_the_lists(data):
    assert len(data.scan.new) == 5 and data.scan.same == 0
    plate = data.attributes("plate.zarr")
    assert plate["ome"]["plate"]["wells"] == [
        {"path": "A/1", "rowIndex": 0, "columnIndex": 0},
        {"path": "B/3", "rowIndex": 1, "columnIndex": 1},
    ]
    assert plate["ome"]["plate"]["acquisitions"] == [{"id": 0}]
    assert plate["fractal"]["provenance"]["scan"] == "init"
    assert data.attributes("plate.zarr/B/3")["ome"]["well"]["images"] == [
        {"path": "0", "acquisition": 0}
    ]
    image = data.records[("plate.zarr/A/1/0", None)]
    assert data.attributes("plate.zarr/A/1/0")["fractal"]["hash"] == image.hash
    assert image.fractal.values == {"acquisition": 0} and image.key is None


def test_a_second_probe(data):
    probe = probe_job(data.folder, wells=["A/1", "C/2"], stamp="t1")
    run_job(probe, data.work)
    scan = data.apply((probe, {})).scans[0]
    # A/1: the plate and the well are the same, and the value of the unit changed.
    assert scan.same == 2
    assert [(one.path, one.id) for one in scan.changed] == [("plate.zarr/A/1", "unit/0")]
    assert {(one.path, one.id) for one in scan.new} == {
        ("plate.zarr/C/2", None),
        ("plate.zarr/C/2", "unit/0"),
    }
    assert {(one.path, one.id) for one in scan.not_seen} == {
        ("plate.zarr/B/3", None),
        ("plate.zarr/B/3", "unit/0"),
    }
    listed = data.sync().scans[0]
    assert len(listed.nodes) == 7 and len(listed.probe.nodes) == 5


def test_a_failed_job_and_an_apply_that_runs_again(data):
    good, bad = (
        segment(data, "plate.zarr/A/1/0"),
        segment(data, "plate.zarr/B/3/0", fail_on="plate.zarr/B/3/0"),
    )
    run_job(good[0], data.work)
    with pytest.raises(JobFailed, match="has no channel DAPI"):
        run_job(bad[0], data.work)
    first = data.apply(good, bad)
    assert [line.hash for line in first.jobs] == [good[0].hash] and not first.refused
    assert data.attributes("plate.zarr/A/1/0/labels")["ome"]["labels"] == ["nuclei"]
    ledger = data.ledger()
    assert data.apply(good, bad) == first and data.ledger() == ledger


def test_the_refusals(data):
    first, second = segment(data, "plate.zarr/A/1/0"), segment(data, "plate.zarr/A/1/0", sigma=2)
    run_job(first[0], data.work)
    data.apply(first)
    # Another job writes the label of the same image at the same path.
    run_job(second[0], data.work)
    refused = data.apply(second).refused
    assert [one.reason for one in refused] == ["path_exists"]
    # The node of an exact output is not the node that the prediction states.
    third = segment(data, "plate.zarr/B/3/0")
    run_job(third[0], data.work)
    wrong = {"label": third[1]["label"] | {"name": "cells"}}
    assert [one.reason for one in data.apply((third[0], wrong)).refused] == ["not_exact"]
    assert data.apply((third[0], {})).refused == ()
    # A label does not go inside a well.
    table = step_job(
        data.folder,
        "measure",
        "table",
        {"name": "image", "node": node(data.records[("plate.zarr/A/1", None)])},
    )
    (data.folder / "plate.zarr/A/1/tables").mkdir()
    run_job(table, data.work)
    assert data.apply((table, {})).refused == ()  # a table can go inside a well
    assert ("plate.zarr/A/1/tables/nuclei", None) in data.records


def test_two_jobs_of_one_set_that_name_one_node_are_both_refused(data):
    """docs/apply.md: the apply refuses the two jobs when it reads them in one set."""
    first, second = segment(data, "plate.zarr/A/1/0"), segment(data, "plate.zarr/A/1/0", sigma=2)
    other = segment(data, "plate.zarr/B/3/0")
    for job, _outputs in (first, second, other):
        run_job(job, data.work)
    ledger = data.ledger()
    result = data.apply(first, second, other)
    assert [(one.job, one.reason) for one in result.refused] == [
        (first[0].job, "path_exists"),
        (second[0].job, "path_exists"),
    ]
    assert "another job of the set" in result.refused[0].text
    # No list and no record names the node, and the third job is applied.
    assert [line.hash for line in result.jobs] == [other[0].hash]
    assert [one.path for one in result.records] == ["plate.zarr/B/3/0/labels/nuclei"]
    assert ("plate.zarr/A/1/0/labels/nuclei", None) not in data.records
    assert "plate.zarr/A/1/0/labels/nuclei" not in data.ledger()[len(ledger) :]


def test_the_acquisition_is_in_the_plate_before_the_image_is_in_the_well(data, monkeypatch):
    """docs/apply.md, "An image in a well": the plate first, then the well."""
    from fractal_disk import v05

    written, write = [], v05._write

    def record(file, document):
        written.append(str(file.relative_to(data.folder)))
        write(file, document)

    monkeypatch.setattr(v05, "_write", record)
    v05.list_node(
        data.folder, "image", "well", "plate.zarr/A/1", "plate.zarr/A/1/1", "1", {"acquisition": 7}
    )
    assert written == ["plate.zarr/zarr.json", "plate.zarr/A/1/zarr.json"]
    assert {"id": 7} in data.attributes("plate.zarr")["ome"]["plate"]["acquisitions"]
    assert {"path": "1", "acquisition": 7} in data.attributes("plate.zarr/A/1")["ome"]["well"][
        "images"
    ]


def test_the_sync_returns_the_records_of_the_apply(data):
    job = segment(data, "plate.zarr/A/1/0")
    run_job(job[0], data.work)
    data.apply(job)
    result = data.sync()
    assert {(one.path, one.id): one for one in result.records if one.path != "."} == data.records
    applied = {one[0].hash for one in [*data.converts, job]}
    assert {line.hash for line in result.jobs} == applied
    assert result.missing == () and result.unlisted == ()
    # Without the ledger, the nodes with a document come back, and the units do not.
    (data.folder / "fractal" / "ledger.jsonl").unlink()
    again = data.sync()
    assert {(one.path, one.id) for one in again.records} == {
        ref for ref in [(".", None), *data.records] if ref[1] is None
    }
    # One job line for each provenance that a document holds.
    assert {line.hash for line in again.jobs} == applied


def test_missing_and_unlisted(data):
    import shutil

    shutil.rmtree(data.folder / "plate.zarr/B/3")
    job, _ = segment(data, "plate.zarr/A/1/0")
    run_job(job, data.work)  # a job with no apply leaves a label that no list names
    result = data.sync()
    assert [one.path for one in result.missing] == ["plate.zarr/B/3"]
    assert result.unlisted == ("plate.zarr/A/1/0/labels/nuclei",)
    # The sync returns no record for the unit and the image of the missing well.
    assert not [one for one in result.records if one.path.startswith("plate.zarr/B/3")]


def test_the_clear_and_the_job_that_makes_the_data_again(data):
    job = segment(data, "plate.zarr/A/1/0")
    run_job(job[0], data.work)
    data.apply(job)
    label = "plate.zarr/A/1/0/labels/nuclei"
    request = ClearInput(dataset=data.record, nodes=[{"path": label}])
    assert [one.path for one in clear(request).cleared] == [label]
    assert clear(request).cleared == clear(request).cleared != ()
    assert not (data.folder / label).exists()
    assert data.attributes("plate.zarr/A/1/0/labels")["ome"]["labels"] == []
    assert {one.path: one.state for one in data.sync().records}[label] == "no_data"
    # The job runs again with the same hash and a new id.
    again = job[0].model_copy(update={"job": uuid.uuid4()})
    run_job(again, data.work)
    result = data.apply((again, job[1]))
    assert not result.refused and result.records[0].state == "data"
    assert {one.path: one.state for one in data.sync().records}[label] == "data"
    assert data.attributes("plate.zarr/A/1/0/labels")["ome"]["labels"] == ["nuclei"]


def test_the_delete(data):
    job = segment(data, "plate.zarr/A/1/0")
    run_job(job[0], data.work)
    data.apply(job)
    request = DeleteInput(dataset=data.record, nodes=[{"path": "plate.zarr/A/1/0"}])
    first = delete(request)
    assert {one.path for one in first.removed} == {
        "plate.zarr/A/1/0",
        "plate.zarr/A/1/0/labels/nuclei",
    }
    assert set(first.job_hashes) == {data.converts[0][0].hash, job[0].hash}
    assert not (data.folder / "plate.zarr/A/1/0").exists()
    assert data.attributes("plate.zarr/A/1")["ome"]["well"]["images"] == []
    second = delete(request)
    assert set(second.removed) == set(first.removed)
    assert set(second.job_hashes) == set(first.job_hashes)
    # A well: its unit and its image are inside it. The rows and the columns stay.
    well = delete(DeleteInput(dataset=data.record, nodes=[{"path": "plate.zarr/B/3"}]))
    assert {(one.path, one.id) for one in well.removed} == {
        ("plate.zarr/B/3", None),
        ("plate.zarr/B/3", "unit/0"),
        ("plate.zarr/B/3/0", None),
    }
    plate = data.attributes("plate.zarr")["ome"]["plate"]
    assert [one["path"] for one in plate["wells"]] == ["A/1"] and len(plate["rows"]) == 2
    remaining = {(one.path, one.id) for one in data.sync().records}
    assert remaining == {
        (".", None),
        ("plate.zarr", None),
        ("plate.zarr/A/1", None),
        ("plate.zarr/A/1", "unit/0"),
    }


@pytest.mark.parametrize("damage", ["cut", "bytes", "list", "other_job"])
def test_s3_one_job_result_that_is_not_valid_does_not_stop_the_apply(data, damage):
    good, bad = segment(data, "plate.zarr/A/1/0"), segment(data, "plate.zarr/B/3/0")
    run_job(good[0], data.work)
    run_job(bad[0], data.work)
    file = Path(data.work) / "results" / str(bad[0].run) / f"{bad[0].job}.json"
    if damage == "cut":
        file.write_text(file.read_text()[:80])
    elif damage == "bytes":
        file.write_bytes(b"\xff\xfe")
    elif damage == "list":
        file.write_text("[]")
    else:
        file.write_text(file.read_text().replace(str(bad[0].job), str(uuid.uuid4())))
    result = data.apply(good, bad)
    assert [(one.job, one.reason) for one in result.refused] == [(bad[0].job, "not_valid")]
    assert result.refused[0].node.path == "plate.zarr/B/3/0"
    assert f"the job result of the job {bad[0].job} is not valid: " in result.refused[0].text
    # The other job of the set is applied, and the refused one left no line.
    assert [one.path for one in result.records] == ["plate.zarr/A/1/0/labels/nuclei"]
    assert [one.hash for one in result.jobs] == [good[0].hash]
    assert bad[0].hash not in data.ledger()


def test_s4_a_delete_of_unlisted_data_changes_no_other_document(data):
    image, well = (
        data.folder / "plate.zarr/A/1/0/zarr.json",
        data.folder / "plate.zarr/A/1/zarr.json",
    )
    (data.folder / "plate.zarr/A/1/0/0").mkdir()
    (data.folder / "plate.zarr/A/1/0/0/zarr.json").write_text('{"node_type": "array"}')
    before = image.read_bytes(), well.read_bytes(), data.ledger()
    delete(DeleteInput(dataset=data.record, nodes=[{"path": "plate.zarr/A/1/0/0"}]))
    assert not (data.folder / "plate.zarr/A/1/0/0").exists()
    assert (image.read_bytes(), well.read_bytes(), data.ledger()) == before


def test_s8_a_delete_of_a_folder_that_is_no_node_unlists_what_is_inside(data):
    request = DeleteInput(dataset=data.record, nodes=[{"path": "plate.zarr/A"}])
    first = delete(request)
    assert {(one.path, one.id) for one in first.removed} == {
        ("plate.zarr/A/1", None),
        ("plate.zarr/A/1", "unit/0"),
        ("plate.zarr/A/1/0", None),
    }
    assert not (data.folder / "plate.zarr/A").exists()
    plate = data.attributes("plate.zarr")["ome"]["plate"]
    assert [one["path"] for one in plate["wells"]] == ["B/3"]
    result = data.sync()
    assert result.missing == () and result.unlisted == ()
    assert delete(request) == first
    # A row folder with wells that the plate lists and the ledger does not know.
    (data.folder / "fractal" / "ledger.jsonl").unlink()
    delete(DeleteInput(dataset=data.record, nodes=[{"path": "plate.zarr/B"}]))
    assert data.attributes("plate.zarr")["ome"]["plate"]["wells"] == []


def test_the_command(data, tmp_path):
    text = run_system_task("sync", SyncInput(dataset=data.record).model_dump_json())
    assert len(json.loads(text)["records"]) == 8


# The safe path: D1, D2, D3, D9 and D10 of docs/bugs.md --------------------------


def plate_at(data, path):
    """A probe of the scan ``at`` that returns one plate at ``path``."""
    fields = probe_job(data.folder).model_dump(mode="json") | {
        "scan": "at",
        "task": task("plate_at"),
        "command": f"{MINI} plate_at",
        "exact": [],
        "parameters": {"path": path},
    }
    return with_hash(ProbeJob, fields)


def test_d1_a_delete_of_the_folder_fractal_in_another_case(data):
    ledger = data.ledger()
    nodes = [{"path": "plate.zarr/A/1/0"}, {"path": "Fractal"}]
    with pytest.raises(ValueError, match="not the path of a node"):
        delete(DeleteInput(dataset=data.record, nodes=nodes))
    # The delete checks each node before its first write: nothing changed.
    assert data.ledger() == ledger and (data.folder / "plate.zarr/A/1/0").exists()
    with pytest.raises(ValueError, match="not the path of a node"):
        clear(ClearInput(dataset=data.record, nodes=[{"path": "FRACTAL"}]))
    assert data.ledger() == ledger


def test_d2_a_delete_and_a_harness_write_through_a_link(data, tmp_path):
    outside = tmp_path / "outside"
    (outside / "precious").mkdir(parents=True)
    document = {"zarr_format": 3, "node_type": "group", "attributes": {"ome": {"plate": {}}}}
    (outside / "plate.zarr").mkdir()
    (outside / "plate.zarr" / "zarr.json").write_text(json.dumps(document))
    (data.folder / "link").symlink_to(outside, target_is_directory=True)
    (data.folder / "linked.zarr").symlink_to(outside / "plate.zarr", target_is_directory=True)
    for path in ("link/precious", "link", "linked.zarr"):
        with pytest.raises(ValueError, match="not the path of a node"):
            delete(DeleteInput(dataset=data.record, nodes=[{"path": path}]))
    assert (outside / "precious").is_dir()
    # The harness writes no Fractal block in a document outside the dataset.
    with pytest.raises(JobFailed, match="not the path of a node"):
        run_job(plate_at(data, "linked.zarr"), data.work)
    assert json.loads((outside / "plate.zarr" / "zarr.json").read_text()) == document


def test_d3_one_folder_is_one_node(data):
    (data.folder / "x").mkdir()
    for path in ("./p2.zarr", "x/../p2.zarr", "p2.zarr/"):
        probe = plate_at(data, path)
        run_job(probe, data.work)
        assert data.apply((probe, {})).refused == ()
    live = [one for one in data.sync().records if one.name == "p"]
    assert [one.path for one in live] == ["p2.zarr"]
    listed = json.loads((data.folder / "fractal_dataset.json").read_text())["fractal"]["nodes"]
    assert [one["path"]["href"] for one in listed] == ["plate.zarr", "p2.zarr"]
    assert data.attributes("p2.zarr")["fractal"]["hash"] == live[0].hash


def test_d9_and_d10_the_folder_of_a_root_node(data):
    inner = plate_at(data, "plate.zarr/A/1/0/inner.zarr")
    run_job(inner, data.work)
    refused = data.apply((inner, {})).refused
    assert [one.reason for one in refused] == ["not_valid"]
    assert "inside the node" in refused[0].text
    named = plate_at(data, "fractal_plate.zarr")
    run_job(named, data.work)
    assert data.apply((named, {})).refused == ()
    # A path that is no node refuses its job, and the apply goes on with the others.
    bad = plate_at(data, "elsewhere.zarr")
    run_job(bad, data.work)
    result = Path(data.work) / "results" / str(bad.run) / f"{bad.job}.json"
    result.write_text(result.read_text().replace("elsewhere.zarr", "Fractal/x.zarr"))
    refused = data.apply((bad, {})).refused
    assert [one.reason for one in refused] == ["not_valid"]


def test_d5_a_ledger_that_is_not_valid_stops_each_system_task_until_the_repair(data):
    """D5 and D6: an error with a text and a way to repair, not a crash or a skip."""
    file = data.folder / "fractal" / "ledger.jsonl"
    whole = file.read_text()
    lines = whole.splitlines()
    file.write_text("\n".join([*lines[:3], '{"x": 1}', *lines[3:]]) + "\n")
    request = DeleteInput(dataset=data.record, nodes=[{"path": "plate.zarr/A/1/0"}])
    for start in (data.sync, lambda: delete(request), lambda: data.apply(*data.converts)):
        with pytest.raises(ValueError, match=r"line 4 .*fractal-system-task repair-ledger"):
            start()
    assert (data.folder / "plate.zarr/A/1/0").exists()
    assert repair(str(data.folder)).startswith("moved 1 lines")
    assert file.read_text() == whole and len(data.sync().records) == 8


def test_a1_the_command_ends_with_2_for_an_input_that_it_refuses(data, tmp_path, monkeypatch):
    """A refusal comes before the first write, and has its own exit code: the server
    can then remove the stored delete. Another failure ends with 1."""
    files = tmp_path / "in.json", tmp_path / "out.json"
    for nodes, code in ([{"path": "Fractal"}], 2), ([{"path": "plate.zarr/A/1/0"}], 1):
        files[0].write_text(DeleteInput(dataset=data.record, nodes=nodes).model_dump_json())
        monkeypatch.setattr(sys, "argv", ["fractal-system-task", "delete", *map(str, files)])
        # The second delete fails in the middle: the list of the well cannot be read.
        (data.folder / "plate.zarr/A/1/zarr.json").write_text("{" if code == 1 else "{}")
        with pytest.raises(SystemExit) as end:
            main()
        assert end.value.code == code


def test_s5_each_system_task_refuses_another_version(data):
    record = data.record.model_copy(update={"ome_zarr_version": "1.0"})
    ledger = data.ledger()
    nodes = [{"path": "plate.zarr/A/1/0"}]
    for call in (
        lambda: delete(DeleteInput(dataset=record, nodes=nodes)),
        lambda: clear(ClearInput(dataset=record, nodes=nodes)),
        lambda: sync(SyncInput(dataset=record)),
        lambda: apply(ApplyInput(dataset=record, jobs=[]), data.work),
    ):
        with pytest.raises(Refused, match=r"is for OME-Zarr 0\.5, not 1\.0"):
            call()
    assert data.ledger() == ledger and (data.folder / "plate.zarr/A/1/0").exists()


@pytest.mark.parametrize(
    "arguments",
    [
        (),
        ("apply", "in.json", "out.json"),  # no work folder
        ("delete", "in.json"),
        ("other", "in.json", "out.json"),
        ("sync", "in.json", "out.json", "work", "more"),
        ("repair-ledger",),
    ],
)
def test_s7_the_command_with_other_arguments_says_how_to_call_it(
    tmp_path, monkeypatch, capsys, arguments
):
    monkeypatch.chdir(tmp_path)
    monkeypatch.setattr(sys, "argv", ["fractal-system-task", *arguments])
    with pytest.raises(SystemExit) as end:
        main()
    assert end.value.code == 2
    assert capsys.readouterr().err.startswith("usage: fractal-system-task apply ")
    assert list(tmp_path.iterdir()) == []


@pytest.mark.parametrize("second", ["p", "q"])
def test_s6_a_probe_that_returns_one_node_two_times_is_not_applied(data, second):
    fields = plate_at(data, "p2.zarr").model_dump(mode="json") | {
        "task": task("twice"),
        "command": f"{MINI} twice",
        "parameters": {"path": "p2.zarr", "second": second},
    }
    probe = with_hash(ProbeJob, fields)
    run_job(probe, data.work)
    ledger = data.ledger()
    result = data.apply((probe, {}))
    assert [(one.reason, one.node.path) for one in result.refused] == [("path_exists", "p2.zarr")]
    assert "another changeset of the probe returns p2.zarr" in result.refused[0].text
    assert result.records == () and result.scans == () and data.ledger() == ledger


def test_h4_a_value_over_16_kib_fails_the_job_and_is_refused_by_the_apply(data):
    big = "x" * (16 * 1024)
    probe = probe_job(data.folder, wells=["A/1"], stamp=big)
    # The model of the changeset holds the limit (v0.1.0a1), so the task output of
    # such a value is not valid.
    with pytest.raises(JobFailed, match="has at most 16384 bytes"):
        run_job(probe, data.work)
    assert not (Path(data.work) / "results" / str(probe.run) / f"{probe.job}.json").exists()
    # A job result that another harness wrote with such a value: the apply refuses it.
    probe = probe_job(data.folder, wells=["A/1"], stamp="SMALL")
    run_job(probe, data.work)
    file = Path(data.work) / "results" / str(probe.run) / f"{probe.job}.json"
    file.write_text(file.read_text().replace("SMALL", big))
    ledger = data.ledger()
    result = data.apply((probe, {}))
    assert [one.reason for one in result.refused] == ["not_valid"]
    assert "has at most 16384 bytes" in result.refused[0].text and data.ledger() == ledger


def test_s2_the_sync_changes_no_document_that_it_cannot_read(data):
    """S2 of docs/bugs.md: "The sync lists nothing and removes nothing." """
    file = data.folder / "fractal_dataset.json"
    damaged = file.read_text()[:40]
    file.write_text(damaged)
    ledger = data.ledger()
    with pytest.raises(ValueError, match=r"fractal_dataset\.json is not a JSON document"):
        data.sync()
    assert file.read_text() == damaged and data.ledger() == ledger


def test_s1_a_clear_finishes_a_clear_that_stopped(data):
    """S1 of docs/bugs.md: a clear that stopped after its ledger write left the list
    and the folder. The next clear with the same input removes them."""
    job = segment(data, "plate.zarr/A/1/0")
    run_job(job[0], data.work)
    data.apply(job)
    label = "plate.zarr/A/1/0/labels/nuclei"
    LedgerWriter(data.folder).state(data.records[(label, None)].hash, "no_data")
    assert (data.folder / label).exists()
    request = ClearInput(dataset=data.record, nodes=[{"path": label}])
    assert [one.path for one in clear(request).cleared] == [label]
    assert not (data.folder / label).exists()
    assert data.attributes("plate.zarr/A/1/0/labels")["ome"]["labels"] == []
    result = data.sync()
    assert {one.path: one.state for one in result.records}[label] == "no_data"
    assert result.unlisted == () and result.missing == ()
    ledger = data.ledger()
    assert [one.path for one in clear(request).cleared] == [label] and data.ledger() == ledger


# Found in phase 0: D12, D11 and S10 of docs/bugs.md -------------------------------


def test_d12_the_apply_changes_no_list_that_it_cannot_read(data):
    """A ``labels`` group that is not a JSON document is not an absent document: the
    apply refuses the job, and writes no new list over the names of the old one."""
    image = "plate.zarr/A/1/0"
    job, outputs = segment(data, image)
    run_job(job, data.work)
    file = data.folder / image / "labels" / "zarr.json"
    damaged = '{"zarr_format": 3, "attributes": {"ome": {"labels": ["old", "nu'
    file.write_text(damaged)
    ledger = data.ledger()
    refused = data.apply((job, outputs)).refused
    assert [one.reason for one in refused] == ["not_valid"]
    assert "is not a JSON document" in refused[0].text
    assert file.read_text() == damaged and data.ledger() == ledger
    # After the repair of the file, the same apply lists the label beside the old name.
    file.write_text(damaged + 'clei2"]}}}')
    assert data.apply((job, outputs)).refused == ()
    assert data.attributes(f"{image}/labels")["ome"]["labels"] == ["old", "nuclei2", "nuclei"]
    # A delete leaves a list that it cannot read as it is, and removes the folder.
    file.write_text(damaged)
    delete(DeleteInput(dataset=data.record, nodes=[{"path": f"{image}/labels/nuclei"}]))
    assert file.read_text() == damaged
    assert not (data.folder / image / "labels" / "nuclei").exists()


def test_d11_a_dataset_document_with_no_list_refuses_a_root_node(data):
    file = data.folder / "fractal_dataset.json"
    documents = (
        '{"fractal": {"nodes": 3}}',
        "{}",
        "[1, 2",
        '{"fractal": {"nodes": [3]}}',  # the entries of the list are checked too
        '{"fractal": {"nodes": [{"name": "p"}]}}',
        '{"fractal": {"nodes": [{"path": {"href": 3}}]}}',
    )
    for document in documents:
        file.write_text(document)
        probe = plate_at(data, "p2.zarr")
        run_job(probe, data.work)
        refused = data.apply((probe, {})).refused
        assert [one.reason for one in refused] == ["not_valid"]
        assert file.read_text() == document


@pytest.mark.parametrize(
    "well",
    ['{"images": 3}', '{"images": [3]}', '{"images": [{"acquisition": 0}]}', "3"],
)
def test_d11_a_list_of_a_well_that_is_not_valid_refuses_an_image(data, well):
    file = data.folder / "plate.zarr/B/3/zarr.json"
    document = json.loads(file.read_text())
    document["attributes"]["ome"]["well"] = json.loads(well)
    file.write_text(json.dumps(document))
    unit, holder = (
        data.records[("plate.zarr/B/3", "unit/0")],
        data.records[("plate.zarr/B/3", None)],
    )
    job = step_job(
        data.folder,
        "convert",
        "image",
        {"name": "unit", "node": node(unit)},
        {"well": node(holder)},
    )
    job = job.model_copy(update={"job": uuid.uuid4()})
    before = file.read_text()
    (data.folder / "plate.zarr/B/3/1").mkdir()
    (data.folder / "plate.zarr/B/3/1/zarr.json").write_text(
        json.dumps({"attributes": {"ome": {"version": "0.5", "multiscales": [{"name": "1"}]}}})
    )
    result = Path(data.work) / "results" / str(job.run) / f"{job.job}.json"
    done = run_job(data.converts[1][0], data.work)
    text = done.model_dump_json().replace("B/3/0", "B/3/1").replace('"name":"0"', '"name":"1"')
    result.parent.mkdir(parents=True, exist_ok=True)
    result.write_text(text.replace(str(data.converts[1][0].job), str(job.job)))
    refused = data.apply((job, {})).refused
    assert [one.reason for one in refused] == ["not_valid"] and file.read_text() == before
    assert "zarr.json holds " in refused[0].text


def test_s10_a_list_entry_that_is_no_path_of_a_node_does_not_stop_the_sync(data, tmp_path):
    """S10 of docs/bugs.md: the sync names such an entry as missing, reads nothing
    there, and returns the other nodes."""
    before = data.sync()
    outside = tmp_path / "outside.zarr"
    outside.mkdir()
    document = {"zarr_format": 3, "node_type": "group", "attributes": {"ome": {"plate": {}}}}
    (outside / "zarr.json").write_text(json.dumps(document))
    (data.folder / "linked.zarr").symlink_to(outside, target_is_directory=True)
    file = data.folder / "fractal_dataset.json"
    listed = json.loads(file.read_text())
    for path in ("linked.zarr", "../outside.zarr", "fractal"):
        href = {"type": "zarr", "format": "relative", "href": path}
        listed["fractal"]["nodes"].append({"type": "plate", "name": "x", "path": href})
    file.write_text(json.dumps(listed))
    result = data.sync()
    assert [one.path for one in result.missing] == ["linked.zarr", "../outside.zarr", "fractal"]
    assert result.records == before.records and result.jobs == before.jobs
    assert json.loads((outside / "zarr.json").read_text()) == document
