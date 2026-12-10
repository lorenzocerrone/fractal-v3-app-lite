"""One story of the demo dataset as a list of steps, and what "the disk and the
records agree" means at its end. The property tests and the crash tests share it.
"""

import shutil
from pathlib import Path

from fractal_app_lite import Application, demo
from fractal_disk.ledger import repair_ledger

NAME = "demo"
LABEL = {"path": "plate.zarr/A/1/0/labels/nuclei"}


def _flow(application, change):
    flow = application.store.workflow(NAME)
    change(flow)
    application.write_workflow(NAME, flow)


def _threshold(flow):
    flow["steps"][1]["parameters"]["threshold"] = 0.3


def _temporary(flow):
    flow["steps"][1]["temporary"] = True


def _complete(application):
    record = application.run(NAME)
    assert record.state == "complete", application.store.run(record.run)["error"]


def _probed(application):
    # A scan request raises nothing when the process of a probe was killed: it
    # returns the record of a probe that failed, and the user sends the scan again.
    for probe in application.scan(NAME):
        assert probe.state == "done", probe.error


# Each step is a request of a user, or a scan or a run to its end. A step that is
# sent a second time, after a kill, must leave what one sending leaves.
STEPS = [
    ("scan", _probed),
    ("run", _complete),
    ("threshold", lambda application: _flow(application, _threshold)),
    ("run with deletes", _complete),
    ("delete", lambda application: application.delete_nodes(NAME, [LABEL])),
    ("run after the delete", _complete),
    ("temporary", lambda application: _flow(application, _temporary)),
    ("run with a clear", _complete),
]


def not_busy(application, seconds: float = 120.0) -> None:
    """Wait for a run or a probe that an application left when it was killed."""
    import time

    from fractal_app_lite.application import Busy

    limit = time.monotonic() + seconds
    while True:
        try:
            application._take(NAME, "a test")
            application._release(NAME)
            return
        except Busy:
            assert time.monotonic() < limit, "the dataset stays busy"
            time.sleep(0.1)


def make_base(folder: Path, runner) -> Path:
    """A home folder with the demo dataset and no scan, and a copy of it to start
    each story from. Returns the home folder."""
    home = folder / "home"
    application = Application(home, runner)
    demo.create(application, NAME, rows="A", columns=1, fields=2)
    application.store.db.close()
    shutil.copytree(home, folder / "base")
    return home


def reset(home: Path) -> None:
    """Put the home folder back to the state of ``make_base``."""
    shutil.rmtree(home)
    shutil.copytree(home.parent / "base", home)


def nodes_of(application) -> list[tuple]:
    records = application.store.node_records(NAME)
    return sorted((one.path, one.id or "", one.hash, one.state) for one in records)


def check_agreement(application) -> list[tuple]:
    """The done check of the crash tests: the next run is complete and starts no job,
    the ledger needs no repair, and a sync changes no record and finds nothing
    missing and nothing unlisted. Returns the nodes."""
    record = application.run(NAME)
    assert record.state == "complete", application.store.run(record.run)["error"]
    again = application.run(NAME)
    assert again.state == "complete" and again.deleted == 0
    assert application.store.job_records(again.run) == []
    dataset = application.store.dataset(NAME)
    assert repair_ledger(dataset.folder) == []
    before = nodes_of(application)
    result = application.sync(NAME)
    assert list(result.missing) == [] and list(result.unlisted) == []
    after = nodes_of(application)
    assert after == before, f"the sync changed {sorted(set(after) ^ set(before))}"
    assert not list(Path(dataset.folder).rglob("*.tmp"))
    return before
