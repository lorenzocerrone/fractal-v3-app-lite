"""The events of each dataset, and the store that tells them: what a page that
follows a dataset reads."""

import sqlite3
import uuid
from datetime import UTC, datetime

from fractal_app_lite.events import Events
from fractal_app_lite.store import Store
from fractal_spec.models.run.common import RunRequest
from fractal_spec.models.run.db import RunRecord


def test_a_listener_reads_the_events_after_its_number():
    events = Events(keep=3)
    events.add("a", ("run", "1"))
    events.add("b", ("nodes",))
    assert events.since("a", 0) == ([("run", "1")], 1, False)
    assert events.since("b", 0) == ([("nodes",)], 2, False)
    found, last, missed = events.since("a", 1)
    assert found == [] and last == 1 and not missed
    for number in range(4):
        events.add("a", ("job", "1", str(number)))
    # The first event of ``a`` is no longer kept: a listener that saw nothing missed it.
    found, last, missed = events.since("a", 0)
    assert missed and len(found) == 3 and last == events.last("a") == 6
    assert events.since("a", last) == ([], last, False)


def run_record(dataset="screen"):
    return RunRecord(
        run=uuid.uuid4(),
        dataset=dataset,
        request=RunRequest(dataset=dataset),
        workflow={"scans": [], "steps": []},
        state="active",
        started=datetime.now(UTC),
    )


def test_the_store_tells_each_write_that_it_commits():
    store, told = Store(), []
    store.observer = lambda dataset, event: told.append((dataset, event))
    record = run_record()
    store.start_run(record)
    store.end_run(record.run, "stopped", datetime.now(UTC), "the apply failed", "framework")
    run = str(record.run)
    assert told == [("screen", ("run", run)), ("screen", ("run", run))]
    found = store.run(record.run)
    assert found["error"] == "the apply failed" and found["error_kind"] == "framework"
    # A write that fails tells nothing.
    told.clear()
    try:
        with store._write() as db:
            store._emit("screen", "nodes")
            db.execute("insert into nowhere values (1)")
    except sqlite3.OperationalError:
        pass
    assert told == []


def test_a_database_of_an_older_version_gets_the_kind_of_error(tmp_path):
    file = tmp_path / "db.sqlite"
    db = sqlite3.connect(file)
    db.execute(
        "create table runs (run text primary key, dataset text, state text,"
        " number integer, error text, document text not null)"
    )
    db.commit()
    db.close()
    store = Store(file)
    record = run_record()
    store.start_run(record)
    assert store.run(record.run)["error_kind"] is None
    store.set_run_error(record.run, "the runner failed")
    assert store.run(record.run)["error_kind"] == "framework"
