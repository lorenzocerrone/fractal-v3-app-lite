"""The loop with a database in memory and a runner that starts no process."""

import threading
import uuid
from datetime import UTC, datetime

from fractal_engine import FrameworkFailed, Loop, apply_results
from fractal_engine.memory import MemoryDatabase
from fractal_hash import provenance_hash
from fractal_spec.models.apply.common import ApplyResult
from fractal_spec.models.changeset.common import ProbeProvenance
from fractal_spec.models.clear.common import ClearResult
from fractal_spec.models.delete.common import DeleteResult
from fractal_spec.models.ledger.common import JobLine
from fractal_spec.models.run.db import JobUpdate, StoredDelete
from fractal_spec.models.sync.common import ScanList

from .world import DEFINITIONS, World, workflow


class FakeRunner:
    """The disk is a ``World``: its records are the truth that the system tasks read."""

    def __init__(self, world, fails=lambda job: False):
        self.world, self.fails, self.results, self.calls = world, fails, {}, []
        self.broken = None

    def run(self, dataset, jobs, stop):
        for job in jobs:
            now = datetime.now(UTC)
            if stop():
                yield JobUpdate(job=job.job, state="failed", ended=now, error="cancelled")
                continue
            yield JobUpdate(job=job.job, state="running", started=now)
            if self.fails(job):
                yield JobUpdate(job=job.job, state="failed", ended=now, error="ValueError: no")
            else:
                self.results[job.job] = job
                yield JobUpdate(job=job.job, state="done", ended=now)

    def system_task(self, dataset, name, document):
        self.calls.append(name)
        if name == self.broken:
            raise FrameworkFailed(f"the {name} failed")
        world = self.world
        if name == "apply":
            records, lines = [], []
            for one in document.jobs:
                provenance, made = world._apply(self.results[one.job.job])
                records += [one for one in world.records.values() if one.hash in made]
                lines.append(
                    JobLine(
                        line="job",
                        hash=one.job.hash,
                        provenance=provenance,
                        job_mark={"run": one.job.run, "job": one.job.job},
                        nodes=sorted(made),
                    )
                )
            return ApplyResult(records=records, jobs=lines, refused=[]).model_dump_json()
        if name == "delete":
            nodes = [ref for ref in document.nodes if (ref.path, ref.id) in world.records]
            gone = {world.records[(ref.path, ref.id)].hash for ref in nodes}
            hashes = [hash_ for hash_, made in world.nodes_of_job.items() if made & gone]
            world._delete(nodes)
            return DeleteResult(removed=nodes, job_hashes=hashes).model_dump_json()
        for ref in document.nodes:
            record = world.records[(ref.path, ref.id)]
            world.records[(ref.path, ref.id)] = record.model_copy(update={"state": "no_data"})
        return ClearResult(cleared=document.nodes).model_dump_json()


def setup(fails=lambda job: False, world=None):
    world = world or World(rows="AB", columns=[1, 2], fields=2)
    database = MemoryDatabase(world.dataset, DEFINITIONS)
    database.records = dict(world.records)
    provenance = ProbeProvenance.model_validate(world.probe)
    probe = JobLine(
        line="job",
        hash=provenance_hash(provenance),
        provenance=provenance,
        job_mark={"run": uuid.uuid4(), "job": uuid.uuid4()},
        nodes=world.probe_nodes,
    )
    database.scans = {
        "convert_init": ScanList(scan="convert_init", probe=probe, nodes=world.probe_nodes)
    }
    return world, database, FakeRunner(world, fails)


def run(database, runner, flow, **options):
    record = database.start_run(flow)
    loop = Loop(database, runner, record, **options)
    return loop.run(), database.runs[record.run], loop


def counts(record):
    return {one.step: (one.done, one.failed, one.waiting, one.closed) for one in record.counts}


def test_a_failed_job_and_the_runs_after_it():
    bad = {"plate.zarr/B/1/0", "plate.zarr/B/1/1"}
    _world, database, runner = setup(
        lambda job: job.step == "segment" and job.primary.node.path in bad
    )
    state, record, _ = run(database, runner, workflow())
    assert state == "incomplete" and record.ended is not None
    assert counts(record) == {
        "convert": (8, 0, 0, True),
        "segment": (6, 2, 0, False),
        "measure": (6, 0, 2, False),
        "well_table": (3, 0, 1, False),
    }
    assert all(one.applied for one in database.job_records(record.run) if one.state == "done")
    runner.fails = lambda job: False
    state, record, _ = run(database, runner, workflow())
    assert state == "complete"
    assert counts(record)["segment"] == (2, 0, 0, True)
    assert sum(one.exist for one in record.counts) == 8 + 8 + 8 + 4
    state, record, _ = run(database, runner, workflow())
    assert state == "complete" and not database.job_records(record.run) and record.deleted == 0
    # A new parameter: 8 labels, 8 tables of measure and 4 tables of the wells.
    state, record, _ = run(database, runner, workflow(threshold=0.2))
    assert state == "complete" and record.deleted == 20
    assert record.workflow.steps[1].parameters["threshold"] == 0.2


def test_a_temporary_step_and_the_data_that_comes_again():
    _world, database, runner = setup()
    state, record, _ = run(database, runner, workflow(temporary=True))
    assert state == "complete" and runner.calls.count("clear") == 1
    assert sum(one.state == "no_data" for one in database.node_records("screen")) == 8
    flow = workflow(temporary=True).model_dump(mode="json", by_alias=True)
    flow["steps"][3]["parameters"] = {"table_name": "summary"}
    state, record, _ = run(database, runner, type(workflow()).model_validate(flow))
    assert state == "complete" and record.deleted == 4
    assert counts(record)["measure"] == (8, 0, 0, True)
    assert sum(one.state == "no_data" for one in database.node_records("screen")) == 8


def test_a_stop_and_the_apply_of_the_next_run():
    _world, database, runner = setup()
    stop = threading.Event()
    updates = iter(range(100))
    # The user stops the run after the first jobs of convert ended.
    state, record, _ = run(
        database, runner, workflow(), stop=lambda: next(updates) > 6 or stop.is_set()
    )
    assert state == "stopped"
    mine = database.job_records(record.run)
    assert {one.error for one in mine if one.state == "failed"} == {"cancelled"}
    waiting = [one for one in mine if one.state == "done"]
    assert waiting and not any(one.applied for one in waiting)
    # The next run starts the apply of these job results before its first plan.
    state, record, _ = run(database, runner, workflow())
    assert state == "complete" and runner.calls[0] == "apply"
    assert counts(record)["convert"][0] == 8 - len(waiting)


def test_the_apply_of_the_waiting_job_results_without_a_run():
    """docs/server.md: before a delete of a user, the server starts the apply on each
    waiting job result that a stopped run left."""
    _world, database, runner = setup()
    updates = iter(range(100))
    state, _record, _ = run(database, runner, workflow(), stop=lambda: next(updates) > 6)
    assert state == "stopped"
    waiting = database.unapplied("screen")
    nodes = len(database.node_records("screen"))
    result = apply_results(database, runner, database.dataset("screen"), waiting)
    assert len(result.jobs) == len(waiting) > 0
    assert not database.unapplied("screen")
    assert len(database.node_records("screen")) > nodes
    assert apply_results(database, runner, database.dataset("screen"), []) is None


def test_a_delete_starts_alone_and_the_counts_follow_each_plan():
    """docs/run.md, "The loop": the loop starts the jobs from the plan that follows the
    delete. docs/run-records.md, write 8: the counts after each plan and at the end."""
    _world, database, runner = setup()
    run(database, runner, workflow())
    events = runner.calls = []
    jobs_of, counts_of = runner.run, database.write_counts

    def run_jobs(dataset, jobs, stop):
        events.append("jobs")
        return jobs_of(dataset, jobs, stop)

    def write_counts(run_id, step_counts):
        events.append("counts")
        return counts_of(run_id, step_counts)

    runner.run, database.write_counts = run_jobs, write_counts
    state, record, _ = run(database, runner, workflow(threshold=0.2))
    assert state == "complete" and record.deleted > 0
    # The first plan holds the delete and jobs: only the delete starts.
    assert events[:4] == ["counts", "delete", "counts", "jobs"]
    # Each delete and each start of jobs comes from a plan, with its counts; a plan
    # follows each apply.
    for at, event in enumerate(events):
        if event in ("delete", "jobs"):
            assert events[at - 1] == "counts"
        if event == "apply":
            assert "counts" in events[at + 1 :]
    # The last plan holds nothing to start, and the run ends with the counts.
    assert events[-2:] == ["counts", "counts"]
    assert all(one.closed for one in record.counts)


def test_a_stored_delete_and_a_system_task_that_fails():
    _world, database, runner = setup()
    run(database, runner, workflow())
    runner.broken = "delete"
    state, record, loop = run(database, runner, workflow(threshold=0.2))
    assert state == "stopped" and loop.error == "the delete failed"
    assert len(database.deletes) == 1 and database.deletes[0].run == record.run
    # A delete that started is finished, also with another workflow.
    runner.broken = None
    extra = StoredDelete(
        dataset="screen", system_task="delete", nodes=[{"path": "plate.zarr/A/1/0/labels/nuclei"}]
    )
    database.store_delete(extra)
    state, record, _ = run(database, runner, workflow())
    assert state == "complete" and not database.deletes
    assert counts(record)["segment"][0] == 8 and record.deleted == 0


# The loop always ends its run: E3 and E4 of docs/bugs.md ---------------------------


def unended(database, record):
    return [one for one in database.job_records(record.run) if one.state not in ("done", "failed")]


def test_e3_a_result_of_a_system_task_that_is_not_valid_ends_the_run():
    _world, database, runner = setup()
    answer = runner.system_task
    runner.system_task = lambda dataset, name, document: (
        '{"records": 5}' if name == "apply" else answer(dataset, name, document)
    )
    state, record, loop = run(database, runner, workflow())
    assert state == "stopped" and record.state == "stopped" and record.ended is not None
    assert loop.error.startswith("the result of the apply is not valid")
    # The error and its kind are in the write that ends the run.
    assert database.errors[record.run] == (loop.error, "framework")
    assert not unended(database, record)


def test_e3_an_error_of_the_database_ends_the_run():
    _world, database, runner = setup()

    def end_apply(*_):
        raise RuntimeError("the disk is full")

    database.end_apply = end_apply
    state, record, loop = run(database, runner, workflow())
    assert state == "stopped" and record.state == "stopped" and record.ended is not None
    assert loop.error == "RuntimeError: the disk is full"
    assert database.errors[record.run] == (loop.error, "application")


def test_e4_a_runner_that_fails_leaves_no_job_submitted_or_running():
    _world, database, runner = setup()
    asked = []

    def broken(dataset, jobs, stop):
        asked.append(stop)
        yield JobUpdate(job=jobs[0].job, state="running", started=datetime.now(UTC))
        raise OSError("the place is gone")

    runner.run = broken
    state, record, loop = run(database, runner, workflow())
    assert state == "stopped" and loop.error == "the runner failed: the place is gone"
    mine = database.job_records(record.run)
    assert len(mine) == 8 and not unended(database, record)
    assert {one.error for one in mine} == {"the run ended: the runner failed: the place is gone"}
    # The loop tells the runner to cancel what can still run.
    assert asked[0]() is True


def test_e4_a_runner_that_ends_early_leaves_no_job_submitted_or_running():
    _world, database, runner = setup()

    def early(dataset, jobs, stop):
        for job in jobs:
            yield JobUpdate(job=job.job, state="running", started=datetime.now(UTC))

    runner.run = early
    state, record, _ = run(database, runner, workflow())
    assert state == "incomplete" and record.ended is not None
    mine = database.job_records(record.run)
    assert len(mine) == 8 and not unended(database, record)
    assert {one.error for one in mine} == {"the runner gave no end state for the job"}


# An apply while other jobs run: docs/run.md, "The loop" ----------------------------


class SlowRunner(FakeRunner):
    """The last job of convert ends only after the loop started a job of another
    step, or after ten seconds. ``most`` is the largest number of system tasks that
    ran at one time."""

    def __init__(self, world):
        super().__init__(world)
        self.later, self.lock, self.active, self.most = threading.Event(), threading.Lock(), 0, 0
        self.slow_waited = None

    def run(self, dataset, jobs, stop):
        if any(job.step != "convert" for job in jobs):
            self.later.set()
        slow = [job for job in jobs if job.step == "convert"][-1:]
        yield from super().run(dataset, [job for job in jobs if job not in slow], stop)
        for job in slow:
            yield JobUpdate(job=job.job, state="running", started=datetime.now(UTC))
            self.slow_waited = self.later.wait(10)
            yield from super().run(dataset, [job], stop)

    def system_task(self, dataset, name, document):
        with self.lock:
            self.active += 1
            self.most = max(self.most, self.active)
        try:
            return super().system_task(dataset, name, document)
        finally:
            with self.lock:
                self.active -= 1


def slow_setup():
    world, database, _ = setup()
    return world, database, SlowRunner(world)


def test_a_later_step_starts_while_a_job_of_an_earlier_step_runs():
    _world, database, runner = slow_setup()
    state, record, _ = run(database, runner, workflow())
    # The slow convert ended only after a segment job started: the loop applied the
    # other convert jobs while it ran.
    assert runner.slow_waited is True
    assert state == "complete"
    assert counts(record) == {
        "convert": (8, 0, 0, True),
        "segment": (8, 0, 0, True),
        "measure": (8, 0, 0, True),
        "well_table": (4, 0, 0, True),
    }
    mine = database.job_records(record.run)
    assert all(one.applied for one in mine) and len({one.hash for one in mine}) == len(mine)
    assert runner.most == 1  # one apply at a time
    # A second run starts no job and deletes no node.
    state, record, _ = run(database, runner, workflow())
    assert state == "complete" and not database.job_records(record.run) and record.deleted == 0


def test_a_stop_while_a_job_runs_and_jobs_of_a_later_step_ended():
    _world, database, runner = slow_setup()
    state, record, _ = run(database, runner, workflow(), stop=runner.later.is_set)
    assert state == "stopped"
    assert not unended(database, record)
    mine = database.job_records(record.run)
    assert {one.error for one in mine if one.state == "failed"} <= {"cancelled"}
    # The next run applies what waits, and completes the workflow.
    state, record, _ = run(database, runner, workflow())
    assert state == "complete" and all(one.closed for one in record.counts)
    assert sum(one.exist for one in record.counts) == 8 + 8 + 8 + 4


def test_a_delete_waits_for_the_jobs_that_run_and_the_results_that_wait():
    """docs/run.md: a plan with a delete starts nothing while a job runs or a job
    result waits for its apply."""
    _world, database, runner = setup()
    run(database, runner, workflow())
    runner.calls = []
    record = database.start_run(workflow(threshold=0.2))
    loop = Loop(database, runner, record)
    loop._events, loop._batches = None, {1: set()}  # a call of the runner that runs
    assert loop.one_plan() == "wait" and loop.plan.deletes
    loop._batches = {}
    assert loop.one_plan() == "system task" and runner.calls == ["delete"]
