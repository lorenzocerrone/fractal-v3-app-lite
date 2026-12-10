"""The data service of the application gives the files of a dataset to a viewer in
a page: it starts the program ``serve`` of the system tasks, and opens no file of
the dataset itself. The program here is of the test: it writes its state and waits."""

import json
import os
import sys

import pytest
from fractal_app_lite.errors import Refused
from fractal_app_lite.files import LocalFiles
from fractal_spec.models.node.db import DatasetRecord

# It says what it was given, writes the state that the runner waits for, and waits.
FAKE = f"""#!{sys.executable}
import json, os, sys, time
here = os.path.dirname(os.path.abspath(__file__))
with open(os.path.join(here, "args"), "a") as out:
    out.write(json.dumps(sys.argv[1:]) + "\\n")
if os.path.exists(os.path.join(here, "fails")):
    sys.exit("the dataset is not there")
state = sys.argv[3]
with open(state + ".tmp", "w") as out:
    json.dump({{"pid": os.getpid(), "port": 4321, "token": "token-%d" % os.getpid()}}, out)
os.replace(state + ".tmp", state)
time.sleep(120)
"""
HERE = "http://127.0.0.1:8765"


@pytest.fixture
def runner(tmp_path):
    bin = tmp_path / "bin"
    bin.mkdir()
    (bin / "fractal-system-task").write_text(FAKE)
    (bin / "fractal-system-task").chmod(0o755)
    runner = LocalFiles(tmp_path / "work", bin, kill_after=5)
    yield runner
    for name in list(runner._serving):
        runner.stop(name)


@pytest.fixture
def dataset(tmp_path):
    return DatasetRecord(name="screen", folder=str(tmp_path / "screen"), ome_zarr_version="0.5")


def calls(tmp_path) -> list[list[str]]:
    return [json.loads(line) for line in (tmp_path / "bin" / "args").read_text().splitlines()]


def process_of(address: str) -> int:
    return int(address.rsplit("-", 1)[1])


def alive(pid: int) -> bool:
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    return True


def test_the_runner_starts_the_server_of_the_files(runner, dataset, tmp_path):
    address = runner.address(dataset, [HERE])
    pid = process_of(address)
    assert address == f"http://127.0.0.1:4321/token-{pid}"
    state = tmp_path / "work" / "screen" / "serve" / "serve.json"
    (given,) = calls(tmp_path)
    # The folder of the dataset, where the state goes, and who reads the answers.
    assert given[:3] == ["serve", str(tmp_path / "screen"), str(state)]
    assert given[3:] == ["--idle", "900.0", "--parent", str(os.getpid()), "--origin", HERE]
    assert (state.parent / "serve.log").is_file()

    # One process for a dataset: a second question finds it.
    assert runner.address(dataset, [HERE]) == address
    assert runner.address(dataset) == address
    assert len(calls(tmp_path)) == 1

    # Another dataset has its own.
    other = DatasetRecord(name="other", folder=str(tmp_path / "other"), ome_zarr_version="0.5")
    second = runner.address(other, [HERE])
    assert second != address and alive(pid) and alive(process_of(second))
    assert calls(tmp_path)[1][1] == str(tmp_path / "other")

    assert runner.stop(dataset) is True
    assert not alive(pid) and alive(process_of(second))
    assert runner.stop(dataset) is False
    assert runner.stop("other") is True
    assert runner.stop("never") is False


def test_a_new_page_and_a_server_that_ended(runner, dataset, tmp_path):
    first = runner.address(dataset, [HERE])
    # A page of another address of this machine asks: the server starts again, and
    # it answers both.
    second = runner.address(dataset, ["http://localhost:8765"])
    assert second != first and not alive(process_of(first))
    assert calls(tmp_path)[1][7:] == ["--origin", HERE, "--origin", "http://localhost:8765"]
    assert runner.address(dataset, [HERE]) == second

    # The server ended, as after a time with no request: the next question starts one.
    os.kill(process_of(second), 9)
    runner._serving["screen"][0].wait()
    third = runner.address(dataset, [HERE])
    assert third != second and alive(process_of(third))
    assert len(calls(tmp_path)) == 3

    # The dataset has another folder now: the server of the old one ends.
    moved = dataset.model_copy(update={"folder": str(tmp_path / "moved")})
    fourth = runner.address(moved)
    assert not alive(process_of(third))
    assert calls(tmp_path)[3][1] == str(tmp_path / "moved") and "--origin" not in calls(tmp_path)[3]
    assert runner.address(moved) == fourth


def test_a_server_that_does_not_start(runner, dataset, tmp_path):
    (tmp_path / "bin" / "fails").write_text("")
    with pytest.raises(Refused, match="did not start: the dataset is not there"):
        runner.address(dataset, [HERE])
    assert "screen" not in runner._serving
    (tmp_path / "bin" / "fails").unlink()
    assert runner.address(dataset, [HERE]).startswith("http://127.0.0.1:4321/token-")

    empty = LocalFiles(tmp_path / "work", tmp_path / "nothing")
    with pytest.raises(Refused, match="fractal-system-task is not a command"):
        empty.address(dataset)
    with pytest.raises(ValueError, match="not a name for the work folder"):
        runner.address(dataset.model_copy(update={"name": "../x"}))
