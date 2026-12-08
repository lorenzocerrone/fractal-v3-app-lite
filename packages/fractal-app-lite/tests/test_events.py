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


def test_the_runs_of_a_dataset_in_pages_and_one_run_by_its_id():
    store = Store()
    records = [run_record() for _ in range(500)]
    for record in records:
        store.start_run(record)
    store.start_run(run_record("other"))
    first = store.runs("screen", limit=50)
    assert [one["number"] for one in first] == list(range(500, 450, -1))
    second = store.runs("screen", limit=50, before=first[-1]["number"])
    assert [one["number"] for one in second] == list(range(450, 400, -1))
    assert len(store.runs("screen")) == 500 and len(store.runs()) == 501
    assert store.run(records[7].run)["number"] == 8
    assert store.run(uuid.uuid4()) is None
    store.end_run(records[3].run, "complete", datetime.now(UTC))
    assert len(store.runs("screen", state="active")) == 499
    plan = store.db.execute(
        "explain query plan select document from runs where dataset = ? and number < ?"
        " order by number desc limit 50",
        ("screen", 10),
    ).fetchall()
    assert "runs_of_dataset" in str(plan)


def test_the_job_results_that_wait_are_a_query(tmp_path):
    from fractal_spec.models.run.db import JobRecord

    store = Store(tmp_path / "db.sqlite")
    record = run_record()
    store.start_run(record)
    job = JobRecord.model_validate(
        {
            "run": str(record.run),
            "job": str(uuid.uuid4()),
            "hash": "0" * 64,
            "state": "done",
            "step": "segment",
            "primary": {"path": "plate.zarr/A/1/0"},
        }
    )
    store.add_jobs([job])
    # No job to apply: a done job with no ``to_apply`` is not a waiting result.
    assert store.unapplied("screen") == []
    row = store.db.execute("select state, applied from jobs").fetchone()
    assert row == ("done", 0)
    # A database of an older version gets the columns from the documents.
    store.db.execute("drop index jobs_waiting")
    store.db.execute("alter table jobs drop column state")
    store.db.execute("alter table jobs drop column applied")
    store.db.close()
    again = Store(tmp_path / "db.sqlite")
    assert again.db.execute("select state, applied from jobs").fetchone() == ("done", 0)
