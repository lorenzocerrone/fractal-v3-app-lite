"""A place for the tests of the local runner: a folder ``bin`` with a harness of the
test, and what tells whether its processes still run. The harness is a script whose
file ``mode`` says what it does:

- ``polite``, ``deaf``, ``crash``: it starts a "task", a child that ignores SIGTERM and
  writes a file, and then waits, ignores SIGTERM too, or ends with an error.
- ``gate``: it waits for the file ``go``, writes the job result and ends with 0.
- ``orphan``: it starts the task, waits for the file ``go`` and ends with 0, with no
  job result: its task still runs.
- ``no-result``: it ends with 0 at once.
- ``bytes``: it prints bytes that are not UTF-8 and ends with an error.
- ``count``: it writes how many harnesses run at the same time, and ends as ``gate``
  with no wait.
"""

import contextlib
import json
import os
import signal
import subprocess
import sys
import time
import uuid
from pathlib import Path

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
import json, os, signal, subprocess, sys, time
from pathlib import Path
here = Path(__file__).parent
mode = (here / "mode").read_text()


def result():
    job = json.loads(Path(sys.argv[1]).read_text())
    file = Path(sys.argv[2]) / "results" / job["run"] / (job["job"] + ".json")
    file.parent.mkdir(parents=True, exist_ok=True)
    file.write_text("{{}}")


def wait_for_go():
    while not (here / "go").exists():
        time.sleep(0.02)


with open(here / "pids", "a") as pids:
    pids.write(f"{{os.getpid()}} ")
if mode == "no-result":
    sys.exit(0)
if mode == "bytes":
    sys.stderr.buffer.write(b"\\xff\\xfe the harness prints bytes\\n")
    sys.exit(1)
if mode == "gate":
    wait_for_go()
    result()
    sys.exit(0)
if mode == "count":
    mine = here / "running" / str(os.getpid())
    mine.parent.mkdir(exist_ok=True)
    mine.write_text("")
    time.sleep(0.3)
    with open(here / "seen", "a") as seen:
        seen.write(f"{{len(list(mine.parent.iterdir()))}} ")
    mine.unlink()
    result()
    sys.exit(0)
if mode == "deaf":
    signal.signal(signal.SIGTERM, signal.SIG_IGN)
task = subprocess.Popen([sys.executable, "-c", {task!r}, str(here / "beat")])
with open(here / "pids", "a") as pids:
    pids.write(f"{{task.pid}} ")
if mode == "crash":
    time.sleep(0.3)
    sys.exit("the harness of the test ends with an error")
if mode == "orphan":
    wait_for_go()
    sys.exit(0)
while True:
    time.sleep(0.05)
"""

# A program that takes the part of an app that is killed: it starts the jobs of a
# file with a runner of its own, and reads their updates until it ends.
DRIVER = """
import json, sys
from fractal_runner_local import LocalRunner
from fractal_spec.models.node.db import DatasetRecord
from fractal_spec.models.task.common import ProbeJob
work, bin_, dataset, jobs = sys.argv[1:5]
runner = LocalRunner(work, bin_, kill_after=0.5)
jobs = [ProbeJob.model_validate(one) for one in json.loads(open(jobs).read())]
for update in runner.run(DatasetRecord.model_validate_json(dataset), jobs, lambda: False):
    pass
"""


def alive(pid: int) -> bool:
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    return True


def make_place(folder: Path) -> Path:
    """The folder ``bin`` with the harness of the test."""
    bin_ = folder / "bin"
    bin_.mkdir()
    harness = bin_ / "fractal-harness"
    harness.write_text(HARNESS.format(python=sys.executable, task=TASK))
    harness.chmod(0o755)
    (bin_ / "scan").write_text("")  # the command of the job is a file of the bin
    return bin_


def pids_of(place: Path) -> list[int]:
    file = place / "pids"
    return [int(pid) for pid in file.read_text().split()] if file.exists() else []


def end_place(place: Path) -> None:
    """End what the harnesses of the place started."""
    for pid in pids_of(place):
        with contextlib.suppress(ProcessLookupError, PermissionError):
            os.kill(pid, signal.SIGKILL)


def dataset_of(folder: Path) -> DatasetRecord:
    return DatasetRecord(name="screen", folder=str(folder / "data"), ome_zarr_version="0.5")


def probe(dataset: DatasetRecord, run: uuid.UUID | None = None) -> ProbeJob:
    return ProbeJob(
        run=run or uuid.uuid4(),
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


def wait_for(condition, seconds: float = 20.0, what: str = "the condition") -> None:
    """Wait until ``condition`` gives a true value: a test orders its events with
    files and states, and never with a sleep of a fixed time."""
    limit = time.monotonic() + seconds
    while not condition():
        assert time.monotonic() < limit, f"{what} did not come in {seconds} s"
        time.sleep(0.02)


def assert_nothing_runs(place: Path) -> None:
    pids = pids_of(place)
    limit = time.monotonic() + 2  # the time for the system to remove an ended process
    while time.monotonic() < limit and any(alive(pid) for pid in pids):
        time.sleep(0.05)
    assert not any(alive(pid) for pid in pids), "a process of the job still runs"
    if (place / "beat").exists():
        size = (place / "beat").stat().st_size
        time.sleep(0.2)
        assert (place / "beat").stat().st_size == size, "the task still writes"


def start_driver(folder: Path, place: Path, jobs: list[ProbeJob]) -> subprocess.Popen:
    """Start the jobs in another process, which a test can kill as an app is killed."""
    file = folder / f"jobs-{uuid.uuid4().hex}.json"
    file.write_text(json.dumps([job.model_dump(mode="json") for job in jobs]))
    dataset = dataset_of(folder).model_dump_json()
    return subprocess.Popen(
        [sys.executable, "-c", DRIVER, str(folder / "work"), str(place), dataset, str(file)]
    )
