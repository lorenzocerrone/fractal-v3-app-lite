"""What the local runner starts and where it writes, R9 and R10 of docs/bugs.md.
Every file is below ``tmp_path``."""

import sys

import pytest
from fractal_runner_local import CommandFailed, LocalRunner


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
