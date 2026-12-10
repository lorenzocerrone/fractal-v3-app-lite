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


@pytest.fixture
def two(runner, tmp_path):
    """The runner with the environment of one task package beside the default one."""
    other = tmp_path / "other" / "bin"
    other.mkdir(parents=True)
    for name in ("convert", "fractal-harness", "fractal-system-task"):
        script = other / name
        script.write_text(f"#!{sys.executable}\nimport sys\nprint('other', *sys.argv[1:])\n")
        script.chmod(0o755)
    runner.environments = Lookup({"converter": other})
    return runner


class Lookup(dict):
    """The environments that the runner is given, by name, or by name and version:
    it reads them, and writes none."""

    def bin(self, package, version):
        return self.get((package, version)) or self.get(package)

    def bins(self):
        return list(self.values())


class _Task:
    def __init__(self, package, version="1.0.0"):
        self.package, self.version = package, version


def test_a_task_package_has_its_environment_by_name_or_by_name_and_version(two, tmp_path):
    other = two.environments["converter"]
    assert two.bin_of(_Task("converter")) == other
    assert two.bin_of(_Task("mini")) == two.default and two.bin_of() == two.default
    newer = tmp_path / "newer"
    two.environments[("converter", "2.0.0")] = newer
    assert two.bin_of(_Task("converter", "2.0.0")) == newer
    assert two.bin_of(_Task("converter", "1.0.0")) == other


def test_a_command_of_one_package_is_not_a_command_of_another(two):
    """A14 with two environments: the command of a task is a name in the bin of the
    environment of its own package."""
    assert two.refuses("convert init", _Task("converter")) is None
    assert "is not a command of the environment" in two.refuses("convert init", _Task("mini"))
    assert "is not a command of the environment" in two.refuses("tool", _Task("converter"))
    with pytest.raises(CommandFailed, match="is not a command of the environment"):
        two.command(["tool"], _Task("converter"))


def test_a_command_with_no_package_is_found_in_each_environment(two):
    """The registration of a package: the default environment first, then the others."""
    assert two.command(["tool", "manifest"]) == "ran manifest\n"
    assert two.command(["convert", "manifest"]) == "other manifest\n"
    with pytest.raises(CommandFailed, match="is not a command of the environment"):
        two.command(["absent"])


def test_the_harness_and_the_system_tasks_are_of_the_default_environment(two, tmp_path):
    """A task package that holds a program with the name of the harness or of the
    system tasks does not stand in for them, and its bin is first on the path of the
    harness."""
    seen = tmp_path / "seen"
    for name in ("fractal-harness", "fractal-system-task"):
        script = two.default / name
        script.write_text(
            f"#!{sys.executable}\nimport os, sys\n"
            f"first = os.environ['PATH'].split(os.pathsep)[0]\n"
            f"open({str(seen)!r}, 'a').write({name!r} + ' ' + first + '\\n')\n"
            "open(sys.argv[3], 'w').write('{}') if len(sys.argv) > 4 else None\n"
        )
        script.chmod(0o755)
    dataset = DatasetRecord(name="screen", folder=str(tmp_path / "data"), ome_zarr_version="0.5")
    job = ProbeJob(
        run=uuid.uuid4(),
        job=uuid.uuid4(),
        hash="0" * 64,
        scan="init",
        ome_zarr_version="0.5",
        dataset_folder=dataset.folder,
        task={"package": "converter", "name": "init", "version": "1.0.0"},
        command="convert init",
        exact=[],
        parameters={},
    )
    updates = list(two.run(dataset, [job], lambda: False))
    assert updates[-1].error == "the harness ended with no error and wrote no job result"
    assert two.system_task(dataset, "sync", job) == "{}"
    other = str(two.environments["converter"])
    assert seen.read_text().splitlines() == [
        f"fractal-harness {other}",
        f"fractal-system-task {two.default}",
    ]


def test_a_part_of_the_log_of_a_job(runner):
    job = uuid.uuid4()
    folder = runner.job_folder("screen", job)
    folder.mkdir(parents=True)
    assert runner.log_part("screen", job) == {
        "text": "",
        "start": 0,
        "end": 0,
        "size": 0,
        "harness": "",
    }
    (folder / "log.txt").write_text("a" * 10 + "b" * runner.LOG_PART)
    (folder / "harness.err").write_text("the harness")
    last = runner.log_part("screen", job)
    assert last["start"] == 10 and last["end"] == last["size"] == 10 + runner.LOG_PART
    assert set(last["text"]) == {"b"} and last["harness"] == "the harness"
    first = runner.log_part("screen", job, 0)
    assert first["text"].startswith("a" * 10) and first["end"] == runner.LOG_PART
    # A page that follows the log asks from its end: nothing new yet, then the rest.
    assert runner.log_part("screen", job, last["end"])["text"] == ""
    with (folder / "log.txt").open("a") as log:
        log.write("new line\n")
    assert runner.log_part("screen", job, last["end"])["text"] == "new line\n"
    assert runner.log_part("screen", job, 10**9)["start"] == last["size"] + 9
