"""The runs that made a node (docs/centre-pane-plan.md, S3): the step and the primary
node of a job are columns of the store, so the jobs of one node in every run, and the
jobs of one step of a run, are a query."""

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from fractal_app_lite.store import Store
from fractal_spec.models.node.db import NodeRecord
from fractal_spec.models.run.common import RunRequest
from fractal_spec.models.run.db import JobRecord, ProbeRecord, RunRecord

NAME = "screen"
IMAGE = "plate.zarr/A/1/0"
LABEL = f"{IMAGE}/labels/nuclei"
START = datetime(2026, 12, 1, tzinfo=UTC)
SCAN = {
    "id": "convert_init",
    "task": {"package": "example-tasks", "name": "convert_init", "version": "1.0.0"},
    "parameters": {},
}


def task(name: str) -> dict:
    return {"package": "example-tasks", "name": name, "version": "1.0.0"}


def step(id: str, name: str = "segment") -> dict:
    return {
        "id": id,
        "name": id.title(),
        "task": task(name),
        "parameters": {},
        "primary": {"from": [{"scan": "convert_init", "output": "image"}]},
    }


def start(store: Store, *steps: dict, author: str | None = None) -> RunRecord:
    """A new run of the dataset, with a workflow of these steps."""
    number = len(store.runs(NAME))
    record = RunRecord(
        run=uuid.uuid4(),
        dataset=NAME,
        request=RunRequest(dataset=NAME),
        workflow={"scans": [SCAN], "steps": list(steps)},
        state="active",
        started=START + timedelta(days=number),
    )
    store.start_run(record, author)
    return record


def job(run: RunRecord, step: str, primary: str = IMAGE, state: str = "done") -> JobRecord:
    return JobRecord.model_validate(
        {
            "run": str(run.run),
            "job": str(uuid.uuid4()),
            "hash": uuid.uuid4().hex * 2,
            "state": state,
            "step": step,
            "primary": {"path": primary},
        }
    )


def made_by(store: Store, record: JobRecord | ProbeRecord, path: str = LABEL) -> None:
    """The node at ``path``, with the job mark of ``record``."""
    node = NodeRecord.model_validate(
        {
            "path": path,
            "type": "label",
            "name": "nuclei",
            "hash": "1" * 64,
            "provenance": {
                "scheme": 1,
                "task": task("segment"),
                "parameters": {},
                "primary": {"node": "2" * 64, "name": "image"},
            },
            "job_mark": {"run": str(record.run), "job": str(record.job)},
        }
    )
    with store._write() as db:
        store._put_node(db, NAME, node)


@pytest.fixture
def store() -> Store:
    store = Store()
    store.db.execute("insert into datasets values (?, '{}')", (NAME,))
    return store


def test_the_runs_of_a_node_are_the_jobs_of_its_step_on_its_primary_node(store):
    first = start(store, step("segment"), step("measure", "measure"))
    one = job(first, "segment")
    store.add_jobs([one, job(first, "measure"), job(first, "segment", "plate.zarr/A/1/1")])
    second = start(store, step("segment"), author="Claude")
    two = job(second, "segment")
    store.add_jobs([two])
    made_by(store, two)
    # A third run whose job failed: the node stays the one of the second run.
    third = start(store, step("segment"))
    failed = job(third, "segment", state="failed")
    store.add_jobs([failed])
    found = store.node_runs(NAME, LABEL)
    assert found["step"] == "segment" and found["primary"] == {"path": IMAGE, "id": None}
    assert [one["number"] for one in found["runs"]] == [3, 2, 1]
    assert [[job.job for job in run["jobs"]] for run in found["runs"]] == [
        [failed.job],
        [two.job],
        [one.job],
    ]
    newest, made, oldest = found["runs"]
    assert newest["jobs"][0].state == "failed" and newest["state"] == "active"
    assert made["run"] == str(second.run) and made["author"] == "Claude"
    assert oldest["author"] is None
    assert made["started"].startswith("2026-12-02") and made["ended"] is None
    assert found["other_ids"] == []


def test_a_step_that_was_renamed_breaks_the_match_and_the_answer_says_so(store):
    """The match is by the id of the step: a run of the step under its old id is not
    in ``runs``, and ``other_ids`` names it."""
    first = start(store, step("segment"), step("measure", "measure"))
    old = job(first, "segment")
    store.add_jobs([old, job(first, "measure")])
    second = start(store, step("nuclei"), step("measure", "measure"))
    new = job(second, "nuclei")
    store.add_jobs([new, job(second, "measure")])
    made_by(store, new)
    found = store.node_runs(NAME, LABEL)
    assert found["step"] == "nuclei" and [run["number"] for run in found["runs"]] == [2]
    assert found["other_ids"] == [{"run": str(first.run), "number": 1, "step": "segment"}]
    # A run that had a step of the id is no rename: another step of the same task on
    # the same node, which ``other_ids`` does not name.
    third = start(store, step("nuclei"), step("cells"))
    store.add_jobs([job(third, "nuclei"), job(third, "cells")])
    found = store.node_runs(NAME, LABEL)
    assert [run["number"] for run in found["runs"]] == [3, 2]
    assert [one["number"] for one in found["other_ids"]] == [1]


def test_a_new_step_of_the_task_of_another_step_is_no_rename(store):
    """A step that the run that made the node still has is not an old id."""
    first = start(store, step("cells"))
    store.add_jobs([job(first, "cells")])
    second = start(store, step("cells"), step("nuclei"))
    made = job(second, "nuclei")
    store.add_jobs([job(second, "cells"), made])
    made_by(store, made)
    found = store.node_runs(NAME, LABEL)
    assert [run["number"] for run in found["runs"]] == [2]
    assert found["other_ids"] == []


def test_a_node_whose_job_the_store_does_not_hold_has_no_runs(store):
    record = start(store, step("segment"))
    store.add_jobs([job(record, "segment")])
    made_by(store, job(record, "segment"))  # a job that the store never had
    assert store.node_runs(NAME, LABEL) == {
        "step": None,
        "primary": None,
        "runs": [],
        "other_ids": [],
    }
    with pytest.raises(KeyError):
        store.node_runs(NAME, "plate.zarr/A/1/0/labels/nothing")


def test_a_probe_has_no_step(store):
    probe = ProbeRecord.model_validate(
        {
            "run": str(uuid.uuid4()),
            "job": str(uuid.uuid4()),
            "hash": "3" * 64,
            "state": "done",
            "dataset": NAME,
            "scan": SCAN,
        }
    )
    store.add_jobs([probe])
    row = store.db.execute("select kind, step, primary_path, primary_id from jobs").fetchone()
    assert row == ("probe", None, None, None)
    made_by(store, probe)  # a node of the scan
    assert store.node_runs(NAME, LABEL)["runs"] == []


def test_the_jobs_of_one_step_of_a_run_are_a_query(store):
    record = start(store, step("segment"), step("measure", "measure"))
    jobs = [job(record, name, f"plate.zarr/A/1/{n}") for n, name in enumerate("abab")]
    store.add_jobs(jobs)
    assert [one.job for one in store.job_records(record.run, "a")] == [jobs[0].job, jobs[2].job]
    assert len(store.job_records(record.run)) == 4
    assert store.job_records(record.run, "nowhere") == []
    plan = store.db.execute(
        "explain query plan select document from jobs where run = ? and kind = 'job'"
        " and step = ? order by number",
        (str(record.run), "a"),
    ).fetchall()
    assert "jobs_of_step" in str(plan)
    plan = store.db.execute(
        "explain query plan " + Store.NODE_JOBS, (NAME, IMAGE, "", "segment")
    ).fetchall()
    assert "jobs_of_node" in str(plan)


def test_a_database_of_an_older_version_gets_the_columns_from_the_documents(tmp_path):
    store = Store(tmp_path / "db.sqlite")
    store.db.execute("insert into datasets values (?, '{}')", (NAME,))
    record = start(store, step("segment"))
    made = job(record, "segment")
    other = JobRecord.model_validate(
        job(record, "segment").model_dump() | {"primary": {"path": IMAGE, "id": "spot/1"}}
    )
    store.add_jobs([made, other])
    made_by(store, made)
    store.db.execute("drop index jobs_of_node")
    store.db.execute("drop index jobs_of_step")
    for column in ("step", "primary_path", "primary_id"):
        store.db.execute(f"alter table jobs drop column {column}")
    store.db.close()
    again = Store(tmp_path / "db.sqlite")
    rows = again.db.execute("select step, primary_path, primary_id from jobs order by number")
    assert rows.fetchall() == [("segment", IMAGE, ""), ("segment", IMAGE, "spot/1")]
    found = again.node_runs(NAME, LABEL)
    assert [[one.job for one in run["jobs"]] for run in found["runs"]] == [[made.job]]
    indexes = {row[1] for row in again.db.execute("pragma index_list(jobs)")}
    assert {"jobs_of_node", "jobs_of_step", "jobs_waiting"} <= indexes
