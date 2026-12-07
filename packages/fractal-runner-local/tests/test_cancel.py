"""The cancel of the local runner, R1 and R4 of docs/bugs.md, with a harness of the
test: a script that starts a "task", a child that ignores SIGTERM and writes a file.

Every file is below ``tmp_path``, and each test ends the processes that it started.
"""

import contextlib
import os
import signal
import sys
import threading
import time
import uuid
from pathlib import Path

import pytest
from fractal_runner_local import LocalRunner
from fractal_spec.models.node.db import DatasetRecord
from fractal_spec.models.task.common import ProbeJob

TASK = """
import signal, sys, time
signal.signal(signal.SIGTERM, signal.SIG_IGN)
while True:
    with open(sys.argv[1], "a") as beat:
        beat.write(".")
    time.sleep(0.02)
"""

HARNESS = """#!{python}
import os, signal, subprocess, sys, time
from pathlib import Path
here = Path(__file__).parent
mode = (here / "mode").read_text()
if mode == "deaf":
    signal.signal(signal.SIGTERM, signal.SIG_IGN)
task = subprocess.Popen([sys.executable, "-c", {task!r}, str(here / "beat")])
(here / "pids").write_text(f"{{os.getpid()}} {{task.pid}}")
if mode == "crash":
    time.sleep(0.3)
    sys.exit("the harness of the test ends with an error")
while True:
    time.sleep(0.05)
"""


def alive(pid: int) -> bool:
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    return True


@pytest.fixture
def place(tmp_path):
    """The folder ``bin`` with the harness of the test, and the end of what it started."""
    bin_ = tmp_path / "bin"
    bin_.mkdir()
    harness = bin_ / "fractal-harness"
    harness.write_text(HARNESS.format(python=sys.executable, task=TASK))
    harness.chmod(0o755)
    (bin_ / "scan").write_text("")  # the command of the job is a file of the bin
    yield bin_
    if (bin_ / "pids").exists():
        for pid in (bin_ / "pids").read_text().split():
            with contextlib.suppress(ProcessLookupError):
                os.kill(int(pid), signal.SIGKILL)


def run_and_cancel(tmp_path, place, mode: str, cancel: bool = True):
    """Start one job, cancel it when its task writes, and return the job updates."""
    (place / "mode").write_text(mode)
    runner = LocalRunner(tmp_path / "work", place, kill_after=0.5)
    dataset = DatasetRecord(name="screen", folder=str(tmp_path / "data"), ome_zarr_version="0.5")
    job = ProbeJob(
        run=uuid.uuid4(),
        job=uuid.uuid4(),
        hash="0" * 64,
        scan="init",
        ome_zarr_version="0.5",
        dataset_folder=dataset.folder,
        task={"package": "mini", "name": "scan", "version": "1.0.0"},
        command="scan",
        exact=[],
        parameters={},
    )
    updates = []
    stop = (place / "beat").exists if cancel else (lambda: False)
    thread = threading.Thread(
        target=lambda: updates.extend(runner.run(dataset, [job], stop)), daemon=True
    )
    thread.start()
    thread.join(10)
    assert not thread.is_alive(), "the runner still waits for the harness"
    return updates


def assert_nothing_runs(place: Path) -> None:
    harness, task = (int(pid) for pid in (place / "pids").read_text().split())
    limit = time.monotonic() + 2  # the time for the system to remove an ended process
    while time.monotonic() < limit and (alive(harness) or alive(task)):
        time.sleep(0.05)
    assert not alive(harness), "the harness still runs"
    assert not alive(task), "the task still runs after the job said failed"
    size = (place / "beat").stat().st_size
    time.sleep(0.2)
    assert (place / "beat").stat().st_size == size, "the task still writes"


def test_r1_a_cancel_ends_the_task_of_the_harness(tmp_path, place):
    updates = run_and_cancel(tmp_path, place, "polite")
    assert [(one.state, one.error) for one in updates][-1] == ("failed", "cancelled")
    assert_nothing_runs(place)


def test_r4_a_harness_that_ignores_the_signal_is_killed_after_a_time(tmp_path, place):
    updates = run_and_cancel(tmp_path, place, "deaf")
    assert [(one.state, one.error) for one in updates][-1] == ("failed", "cancelled")
    assert_nothing_runs(place)


def test_r1_a_harness_that_ends_with_an_error_leaves_no_task(tmp_path, place):
    updates = run_and_cancel(tmp_path, place, "crash", cancel=False)
    assert updates[-1].state == "failed" and "ends with an error" in updates[-1].error
    assert_nothing_runs(place)
