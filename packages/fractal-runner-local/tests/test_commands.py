"""What the local runner starts and where it writes: R9, R10 and A14 of docs/bugs.md.
Every file is below ``tmp_path``."""

import sys
import uuid

import pytest
from fractal_runner_local import CommandFailed, LocalRunner
from fractal_spec.models.node.db import DatasetRecord
from fractal_spec.models.task.common import ProbeJob


@pytest.fixture
def runner(tmp_path):
    bin_ = tmp_path / "bin"
    bin_.mkdir()
    for folder, name in ((bin_, "tool"), (tmp_path, "outside")):
        script = folder / name
        script.write_text(f"#!{sys.executable}\nimport sys\nprint('ran', *sys.argv[1:])\n")
        script.chmod(0o755)
    (bin_ / "sub").mkdir()
    return LocalRunner(tmp_path / "work", bin_)


def test_r10_a_command_is_a_name_in_the_bin_of_the_environment(runner, tmp_path):
    assert runner.command(["tool", "manifest"]) == "ran manifest\n"
    outside = str(tmp_path / "outside")
    for name in (outside, "/bin/echo", "../outside", "sub/../tool", "./tool", "sub", "absent", ""):
        with pytest.raises(CommandFailed, match="is not a command of the environment"):
            runner.command([name, "manifest"])


@pytest.mark.parametrize("name", ["../../escaped", "..", ".", "", "a/b", "a\\b", "a\nb"])
def test_r9_the_work_folder_of_a_dataset_is_inside_the_work_folder(runner, name):
    with pytest.raises(ValueError, match="not a name"):
        runner.work(name)
    assert runner.work("screen") == runner.work_root / "screen"


def test_a14_the_command_of_a_task_is_a_name_in_the_bin_of_the_environment(runner, tmp_path):
    """A14 of docs/bugs.md: the runner starts no harness for a job whose command is
    another program."""
    assert runner.refuses("tool") is None and runner.refuses("tool segment --fast") is None
    outside = str(tmp_path / "outside")
    bad = (outside, "/bin/echo hello", "../outside", "./tool", "absent x", "", "'tool", None)
    for command in bad:
        assert "is not a command of the environment" in runner.refuses(command)
    (runner.default / "fractal-harness").write_text(f"#!{outside}\n")
    (runner.default / "fractal-harness").chmod(0o755)
    dataset = DatasetRecord(name="screen", folder=str(tmp_path / "data"), ome_zarr_version="0.5")
    job = ProbeJob(
        run=uuid.uuid4(),
        job=uuid.uuid4(),
        hash="0" * 64,
        scan="init",
        ome_zarr_version="0.5",
        dataset_folder=dataset.folder,
        task={"package": "mini", "name": "scan", "version": "1.0.0"},
        command=f"{outside} scan",
        exact=[],
        parameters={},
    )
    updates = list(runner.run(dataset, [job], lambda: False))
    assert [one.state for one in updates] == ["submitted", "failed"]
    assert "is not a command of the environment" in updates[-1].error
