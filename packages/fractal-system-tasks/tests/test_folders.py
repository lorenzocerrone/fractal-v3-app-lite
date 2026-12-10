"""The folders of the place, for a user who chooses the folder of a dataset: the
program ``folders`` reads names and kinds, and opens no file. The application starts
it through the runner, and the runner lists no folder itself."""

import json
import os
import subprocess
import sys
from pathlib import Path

import pytest
from fractal_disk.errors import Refused
from fractal_disk.v05 import DATASET_DOCUMENT
from fractal_system_tasks.folders import folders


class Lister:
    """The function under the name the tests have always used."""

    folders = staticmethod(folders)


@pytest.fixture
def runner():
    return Lister()


def names(answer) -> list[str]:
    return [one["name"] for one in answer["folders"]]


def test_the_folders_of_a_folder(runner, tmp_path):
    place = tmp_path / "place"
    for name in ("beta", "Alpha", "plate.zarr", ".hidden", "screen"):
        (place / name).mkdir(parents=True)
    (place / "notes.txt").write_text("a file is not listed")
    (place / "screen" / DATASET_DOCUMENT).write_text("{}")
    (place / "link").symlink_to(place / "beta", target_is_directory=True)

    answer = runner.folders(str(place))
    assert answer["path"] == str(place) and answer["parent"] == str(tmp_path)
    assert answer["home"] == str(Path.home())
    assert answer["exists"] and answer["folder"] and not answer["dataset"]
    assert answer["error"] is None and answer["more"] == 0
    # By name with no case; a link to a folder is a folder; a hidden one is left out.
    assert names(answer) == ["Alpha", "beta", "link", "plate.zarr", "screen"]
    assert answer["entries"] == 6
    marks = {one["name"]: (one["dataset"], one["zarr"]) for one in answer["folders"]}
    assert marks["screen"] == (True, False) and marks["plate.zarr"] == (False, True)
    assert marks["Alpha"] == (False, False)

    assert names(runner.folders(str(place), hidden=True))[0] == ".hidden"
    assert runner.folders(str(place), hidden=True)["entries"] == 6


def test_a_folder_that_is_a_dataset_and_one_that_is_empty(runner, tmp_path):
    (tmp_path / "screen").mkdir()
    (tmp_path / "screen" / DATASET_DOCUMENT).write_text("{}")
    (tmp_path / "screen" / ".DS_Store").write_text("")
    answer = runner.folders(str(tmp_path / "screen"))
    assert answer["dataset"] and answer["entries"] == 1 and answer["folders"] == []
    (tmp_path / "empty").mkdir()
    (tmp_path / "empty" / ".DS_Store").write_text("")
    empty = runner.folders(str(tmp_path / "empty"))
    assert empty["exists"] and not empty["dataset"] and empty["entries"] == 0


def test_what_is_not_there_and_what_is_no_folder(runner, tmp_path):
    missing = runner.folders(str(tmp_path / "no" / "such"))
    assert not missing["exists"] and not missing["folder"] and missing["folders"] == []
    assert missing["parent"] == str(tmp_path / "no") and missing["error"] is None
    (tmp_path / "file").write_text("x")
    file = runner.folders(str(tmp_path / "file"))
    assert file["exists"] and not file["folder"] and file["folders"] == []
    assert runner.folders("/")["parent"] is None
    assert runner.folders()["path"] == str(Path.home()) == runner.folders("")["path"]


@pytest.mark.skipif(os.geteuid() == 0, reason="the root reads every folder")
def test_a_folder_that_the_user_cannot_read(runner, tmp_path):
    closed = tmp_path / "closed"
    closed.mkdir()
    closed.chmod(0)
    try:
        answer = runner.folders(str(closed))
        assert answer["exists"] and answer["folder"] and answer["error"]
        assert answer["folders"] == []
    finally:
        closed.chmod(0o700)


@pytest.mark.parametrize("path", ["relative/folder", "./here", "/a/../b", "/a/..", 5, "/a\0b"])
def test_a_path_that_is_not_absolute_and_normal_is_refused(runner, path):
    with pytest.raises(Refused, match="not the"):
        runner.folders(path)


def test_the_program_opens_no_file(runner, tmp_path, monkeypatch):
    (tmp_path / "screen").mkdir()
    (tmp_path / "screen" / DATASET_DOCUMENT).write_text("{}")
    (tmp_path / "notes.txt").write_text("x")

    def refuse(*_, **__):
        raise AssertionError("the program opened a file")

    monkeypatch.setattr("builtins.open", refuse)
    monkeypatch.setattr("io.open", refuse)
    monkeypatch.setattr(Path, "open", refuse)
    monkeypatch.setattr(Path, "read_text", refuse)
    monkeypatch.setattr(Path, "read_bytes", refuse)
    answer = runner.folders(str(tmp_path))
    assert [(one["name"], one["dataset"]) for one in answer["folders"]] == [("screen", True)]


def test_the_command_prints_the_answer(tmp_path):
    """The command that the application starts: one JSON object on its output, and
    the exit code 2 for a path or arguments that it refuses."""
    (tmp_path / "screen").mkdir()
    (tmp_path / "screen" / DATASET_DOCUMENT).write_text("{}")
    (tmp_path / ".hidden").mkdir()
    program = [sys.executable, "-m", "fractal_system_tasks.cli"]

    def start(*arguments):
        return subprocess.run([*program, "folders", *arguments], capture_output=True, text=True)

    done = start(str(tmp_path))
    assert done.returncode == 0, done.stderr
    assert names(json.loads(done.stdout)) == ["screen"]
    assert names(json.loads(start(str(tmp_path), "--hidden").stdout)) == [".hidden", "screen"]
    assert json.loads(start().stdout)["path"] == str(Path.home())
    for wrong in (["relative"], ["/a", "/b"], ["--other"]):
        done = start(*wrong)
        assert done.returncode == 2 and done.stdout == "", wrong
