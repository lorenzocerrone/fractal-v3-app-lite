"""The harness alone: one job, a real folder, and a task that is a line of Python."""

import json
import shlex
import sys
import time
import uuid
from pathlib import Path

import pytest
from disk_jobs import converted, probe_job, segment
from fractal_disk import files, v05
from fractal_harness import JobFailed, run_job, task_input
from fractal_harness.cli import TIME_LIMIT, main, time_limit
from fractal_hash import provenance_hash


@pytest.fixture
def data(tmp_path):
    return converted(tmp_path)


def python(code):
    """A command that runs ``code``; its last two arguments are the two files."""
    return f"{sys.executable} -c {shlex.quote(code)}"


def writes(output):
    """A command of a task that writes ``output`` as its task output."""
    return python(f"import sys; open(sys.argv[2], 'wb').write({output!r})")


def job_with(data, command):
    """The job of a segment on the first image, with another command. The provenance
    holds no command, so the hash of the job stays right."""
    job, _ = segment(data, "plate.zarr/A/1/0")
    return job.model_copy(update={"command": command})


def result_of(data, job):
    return Path(data.work) / "results" / str(job.run) / f"{job.job}.json"


def test_the_task_input_of_a_job(data):
    job, _ = segment(data, "plate.zarr/A/1/0")
    document = task_input(job).model_dump(mode="json")
    assert document["primary"]["name"] == "image"
    node = document["primary"]["node"]
    assert node["path"] == "plate.zarr/A/1/0" and node["dataset_folder"] == str(data.folder)
    assert node["absolute_path"] == f"{data.folder}/plate.zarr/A/1/0"
    assert document["parameters"] == {"label_name": "nuclei"}


def test_the_task_input_of_a_probe(tmp_path):
    probe = probe_job(tmp_path, wells=[])
    assert task_input(probe).model_dump(mode="json") == {
        "dataset_folder": str(tmp_path),
        "parameters": {"plate_name": "plate", "wells": []},
    }


def test_a_job_writes_its_block_and_its_result(data):
    job, _ = segment(data, "plate.zarr/A/1/0")
    result = run_job(job, data.work)
    block = data.attributes("plate.zarr/A/1/0/labels/nuclei")["fractal"]
    assert block["role"] == "label" and block["job_mark"]["job"] == str(job.job)
    stored = json.loads(result_of(data, job).read_text())
    assert stored == result.model_dump(mode="json")
    assert stored["provenance"] == block["provenance"]
    # The provenance holds the node reference of each input beside its hash (v0.1.0a2),
    # and the hash of the job does not hold it.
    primary = block["provenance"]["primary"]
    assert primary["path"] == "plate.zarr/A/1/0" and primary["node"] == job.primary.node.hash
    assert provenance_hash(result.provenance) == job.hash
    folder = Path(data.work) / "jobs" / str(job.job)
    assert {one.name for one in folder.iterdir()} == {"input.json", "output.json", "log.txt"}


def test_ha4_the_job_result_is_written_through_a_rename(data, monkeypatch):
    job, _ = segment(data, "plate.zarr/A/1/0")
    replace = files.os.replace

    def stop(old, new):
        if Path(new) == result_of(data, job):
            raise OSError("stopped")
        replace(old, new)

    monkeypatch.setattr(files.os, "replace", stop)
    with pytest.raises(OSError, match="stopped"):
        run_job(job, data.work)
    # A harness that stops in the middle of the write leaves no file at the path. The
    # block of the label is written, so the stop was at the job result.
    assert not result_of(data, job).exists()
    assert "fractal" in data.attributes("plate.zarr/A/1/0/labels/nuclei")


def label(path, parent):
    return {
        "type": "add_label",
        "output": "label",
        "name": "nuclei",
        "path": path,
        "parent": {"path": parent},
    }


GROUP = (
    "import json, pathlib, sys; "
    "folder = pathlib.Path({folder!r}); folder.mkdir(parents=True, exist_ok=True); "
    "ome = dict(version='0.5', multiscales=[dict(name='nuclei')]); "
    "document = dict(zarr_format=3, node_type='group', attributes=dict(ome=ome)); "
    "(folder / 'zarr.json').write_text(json.dumps(document)); "
    "open(sys.argv[2], 'w').write({output!r})"
)


def test_ha2_a_job_that_fails_leaves_no_fractal_block(data):
    image = "plate.zarr/A/1/0"
    changesets = [label(f"{image}/labels/nuclei", image), label(f"{image}/labels/absent", image)]
    code = GROUP.format(
        folder=str(data.folder / image / "labels" / "nuclei"),
        output=json.dumps({"changesets": changesets}),
    )
    job = job_with(data, python(code))
    with pytest.raises(JobFailed, match="labels/absent, which is not on disk"):
        run_job(job, data.work)
    # The first node is on disk, and it holds no block of the job that failed.
    assert "fractal" not in data.attributes(f"{image}/labels/nuclei")
    assert not result_of(data, job).exists()


def test_ha2_a_write_that_fails_removes_the_blocks_of_the_job(data, monkeypatch):
    image = "plate.zarr/A/1/0"
    for name in ("nuclei", "cells"):
        folder = str(data.folder / image / "labels" / name)
        run_job(
            job_with(data, python(GROUP.format(folder=folder, output='{"changesets": []}'))),
            data.work,
        )
    changesets = [label(f"{image}/labels/nuclei", image), label(f"{image}/labels/cells", image)]
    changesets[1]["name"] = "cells"
    write_block, calls = v05.write_block, []

    def stop_at_the_second(dataset, path, block):
        calls.append(path)
        if len(calls) == 2:
            raise OSError("the disk is full")
        write_block(dataset, path, block)

    monkeypatch.setattr(v05, "write_block", stop_at_the_second)
    job = job_with(data, writes(json.dumps({"changesets": changesets}).encode()))
    job = job.model_copy(update={"exact": ()})
    with pytest.raises(OSError, match="the disk is full"):
        run_job(job, data.work)
    assert "fractal" not in data.attributes(f"{image}/labels/nuclei")
    assert "fractal" not in data.attributes(f"{image}/labels/cells")


def again(data, job):
    """The same job with a new id, and a task that leaves the documents as they are."""
    path = "plate.zarr/A/1/0"
    output = json.dumps({"changesets": [label(f"{path}/labels/nuclei", path)]}).encode()
    return job.model_copy(update={"job": uuid.uuid4(), "command": writes(output)})


def test_ha2_a_block_that_a_stopped_job_left_is_written_again(data):
    job, outputs = segment(data, "plate.zarr/A/1/0")
    run_job(job, data.work)  # no apply: no list names the label
    second = again(data, job)
    run_job(second, data.work)
    block = data.attributes("plate.zarr/A/1/0/labels/nuclei")["fractal"]
    assert block["job_mark"]["job"] == str(second.job)
    # The record of the apply and the block on disk state one job mark.
    record = data.apply((second, outputs)).records[0]
    assert str(record.job_mark.job) == block["job_mark"]["job"]
    synced = {one.path: one for one in data.sync().records}[record.path]
    assert synced.job_mark == record.job_mark


def test_ha2_the_block_of_a_listed_node_stays(data):
    job, outputs = segment(data, "plate.zarr/A/1/0")
    run_job(job, data.work)
    data.apply((job, outputs))
    run_job(again(data, job), data.work)
    block = data.attributes("plate.zarr/A/1/0/labels/nuclei")["fractal"]
    assert block["job_mark"]["job"] == str(job.job)


def test_another_version_is_refused(data):
    job, _ = segment(data, "plate.zarr/A/1/0")
    with pytest.raises(JobFailed, match=r"for OME-Zarr 0\.5, not 0\.4"):
        run_job(job.model_copy(update={"ome_zarr_version": "0.4"}), data.work)


def test_a_command_that_does_not_start(data):
    job = job_with(data, "/no/such/program")
    with pytest.raises(JobFailed, match="did not start"):
        run_job(job, data.work)
    assert not result_of(data, job).exists()


def test_a_task_that_fails_gives_the_end_of_what_it_printed(data):
    code = "import sys; [print('line', n) for n in range(30)]; sys.exit(3)"
    with pytest.raises(JobFailed) as failed:
        run_job(job_with(data, python(code)), data.work)
    lines = str(failed.value).splitlines()
    assert len(lines) == 20 and lines[0] == "line 10" and lines[-1] == "line 29"
    # A task that prints nothing: the text names the code.
    with pytest.raises(JobFailed, match="ended with the code 3"):
        run_job(job_with(data, python("import sys; sys.exit(3)")), data.work)


def test_a_task_that_writes_no_task_output(data):
    job = job_with(data, python("pass"))
    with pytest.raises(JobFailed, match="wrote no task output"):
        run_job(job, data.work)
    assert not result_of(data, job).exists()


@pytest.mark.parametrize("output", [b"", b"{", b"[]", b'{"changesets": 3}', b'{"other": 1}'])
def test_a_task_output_that_is_not_valid(data, output):
    with pytest.raises(JobFailed, match="is not valid"):
        run_job(job_with(data, writes(output)), data.work)


def test_ha3_a_task_output_that_is_not_utf8_fails_the_job(data):
    with pytest.raises(JobFailed, match="is not valid"):
        run_job(job_with(data, writes(b'{"changesets": "\xff\xfe"}')), data.work)


def test_a_node_that_is_not_on_disk(data):
    image = "plate.zarr/A/1/0"
    output = json.dumps({"changesets": [label(f"{image}/labels/nuclei", image)]}).encode()
    job = job_with(data, writes(output))
    with pytest.raises(JobFailed, match="which is not on disk"):
        run_job(job, data.work)
    assert not result_of(data, job).exists()


@pytest.mark.parametrize("path", ["../out/labels/nuclei", "/etc/labels/nuclei", "fractal/x"])
def test_a_path_that_is_no_path_of_a_node(data, path):
    output = json.dumps({"changesets": [label(path, "plate.zarr/A/1/0")]}).encode()
    with pytest.raises(JobFailed):
        run_job(job_with(data, writes(output)), data.work)


def test_ha1_a_task_that_hangs_fails_its_job_at_the_limit(data):
    job = job_with(data, python("import time; time.sleep(600)"))
    started = time.monotonic()
    with pytest.raises(JobFailed, match=r"did not end in 0\.5 s, and the harness ended it"):
        run_job(job, data.work, time_limit=0.5)
    assert time.monotonic() - started < 30
    assert not result_of(data, job).exists()
    assert "fractal" not in data.attributes("plate.zarr/A/1/0")["ome"]


def test_ha1_the_limit_of_the_command_is_in_the_environment(data, tmp_path, monkeypatch, capsys):
    monkeypatch.delenv(TIME_LIMIT, raising=False)
    assert time_limit() is None
    monkeypatch.setenv(TIME_LIMIT, "2.5")
    assert time_limit() == 2.5
    file = tmp_path / "job.json"
    file.write_text(job_with(data, python("import time; time.sleep(600)")).model_dump_json())
    monkeypatch.setenv(TIME_LIMIT, "0.5")
    assert run_command(monkeypatch, str(file), data.work) == 1
    assert capsys.readouterr().err.strip().endswith("and the harness ended it")
    for bad in ("soon", "0", "-1", "nan"):
        monkeypatch.setenv(TIME_LIMIT, bad)
        assert run_command(monkeypatch, str(file), data.work) == 1
        assert "not a number of seconds above 0" in capsys.readouterr().err


def run_command(monkeypatch, *arguments):
    monkeypatch.setattr(sys, "argv", ["fractal-harness", *arguments])
    with pytest.raises(SystemExit) as ended:
        main()
    return ended.value.code


def test_the_command(data, tmp_path, monkeypatch, capsys):
    job, _ = segment(data, "plate.zarr/A/1/0")
    file = tmp_path / "job.json"
    file.write_text(job.model_dump_json())
    monkeypatch.setattr(sys, "argv", ["fractal-harness", str(file), data.work])
    main()
    assert result_of(data, job).exists()
    # A job that fails: the error text is the last line of the error output.
    bad = job_with(data, python("pass"))
    file.write_text(bad.model_dump_json())
    assert run_command(monkeypatch, str(file), data.work) == 1
    assert capsys.readouterr().err.strip().splitlines()[-1].endswith("wrote no task output")
    # A file that is no job is a failure of the harness: its text comes after the
    # traceback.
    file.write_text("{}")
    assert run_command(monkeypatch, str(file), data.work) == 1
    error = capsys.readouterr().err
    assert error.startswith("Traceback") and "\nthe harness failed: " in error


@pytest.mark.parametrize("arguments", [(), ("job.json",), ("job.json", "work", "more")])
def test_ha5_the_command_with_other_arguments_says_how_to_call_it(monkeypatch, capsys, arguments):
    assert run_command(monkeypatch, *arguments) == 2
    assert capsys.readouterr().err.startswith("usage: fractal-harness ")
