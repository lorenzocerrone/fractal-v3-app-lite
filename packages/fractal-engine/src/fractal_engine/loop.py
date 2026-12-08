"""The loop: the order of one run. See docs/run.md, "The loop", and
docs/run-records.md.

The loop requests a plan at the start, after each delete, each clear and each apply,
and after the end of each call of the runner. It starts the jobs of a plan while the
jobs of earlier plans still run, and the apply of the job results that wait while
other jobs run: a later step starts as soon as its nodes exist.

One thread, the thread of ``run``, writes each record and starts each system task:
so one apply runs at a time. Each call of ``Runner.run`` gives its job updates in a
thread of its own, which puts them in one queue that the loop reads.

A plan with a delete or a clear starts only that, and only when no job runs and no
job result waits for its apply. While one does, the loop starts nothing from such a
plan: it waits for the jobs, starts the apply and requests a new plan. The loop holds
no state that the next run needs: the records are in the database.
"""

import contextlib
import queue
import threading
import time
import uuid
from collections import Counter
from collections.abc import Callable
from datetime import UTC, datetime
from typing import Literal

from fractal_spec.models.apply.common import ApplyInput, ApplyResult, JobToApply
from fractal_spec.models.changeset.common import JobProvenance
from fractal_spec.models.clear.common import ClearInput, ClearResult
from fractal_spec.models.delete.common import DeleteInput, DeleteResult
from fractal_spec.models.ledger.common import JobLine
from fractal_spec.models.node.common import NodeRef
from fractal_spec.models.node.db import NodeRecord
from fractal_spec.models.run.common import Plan, StepCounts
from fractal_spec.models.run.db import JobRecord, JobUpdate, RunRecord, StoredDelete
from fractal_spec.models.sync.common import ScanList

from fractal_engine.plan import Analysis
from fractal_engine.protocols import Database, FrameworkFailed, Runner


def applied_hashes(lines: list[JobLine], records: list[NodeRecord]) -> set[str]:
    """The hash of each applied job whose nodes all exist."""
    exist = {record.hash for record in records}
    return {
        line.hash
        for line in lines
        if isinstance(line.provenance, JobProvenance) and exist.issuperset(line.nodes)
    }


def lists_of(scans: list[ScanList], records: list[NodeRecord]) -> dict[str, set[str]]:
    """The list of each scan: each node that a probe returned and that is not deleted."""
    exist = {record.hash for record in records}
    return {scan.scan: set(scan.nodes) & exist for scan in scans}


def last_probes(scans: list[ScanList]) -> dict[str, set[str]]:
    """The nodes that the last probe of each scan returned."""
    return {scan.scan: set(scan.probe.nodes) for scan in scans}


def analyse(database: Database, dataset: str, workflow, run=None) -> Analysis:
    """One reading of a workflow on the records of the database as they are now."""
    record = database.dataset(dataset)
    records, scans = database.node_records(dataset), database.scan_lists(dataset)
    return Analysis(
        workflow,
        database.definitions(record.ome_zarr_version),
        record,
        records,
        applied_hashes(database.job_lines(dataset), records),
        lists_of(scans, records),
        run,
        last_probes(scans),
    )


def apply_results(database: Database, runner: Runner, dataset, records: list[JobRecord]):
    """Start the apply on the job results of ``records``, and store what it returns.
    Returns the result, or None when no record has a job to apply. The loop uses it,
    and the server before a delete of a user (docs/server.md)."""
    jobs = tuple(record.to_apply for record in records if record.to_apply is not None)
    if not jobs:
        return None
    document = ApplyInput(dataset=dataset, jobs=jobs)
    try:
        text = runner.system_task(dataset, "apply", document)
    except Exception as error:  # a system task that fails: the framework failed
        raise FrameworkFailed(str(error)) from error
    try:
        result = ApplyResult.model_validate_json(text)
    except ValueError as error:
        raise FrameworkFailed(f"the result of the apply is not valid: {error}") from error
    database.end_apply(dataset.name, result, [record.job for record in records])
    return result


COUNTS_EVERY = 0.5  # seconds


class Loop:
    def __init__(
        self,
        database: Database,
        runner: Runner,
        run: RunRecord,
        stop: Callable[[], bool] = lambda: False,
        notify: Callable[[], None] = lambda: None,
    ):
        self.database, self.runner, self.record = database, runner, run
        self.stop, self.notify = stop, notify
        self.dataset = database.dataset(run.dataset)
        self.plan: Plan | None = None
        self.refused: Counter[str] = Counter()  # refused changesets, by step
        self.refused_hashes: set[str] = set()
        self.error: str | None = None
        # Why the run stopped with an error: ``framework`` when a system task or the
        # runner failed, ``application`` for any other error.
        self.error_kind: str | None = None

    # The system tasks -------------------------------------------------------------

    def _system(self, name: str, document, result):
        try:
            text = self.runner.system_task(self.dataset, name, document)
        except Exception as error:  # a system task that fails: the framework failed
            raise FrameworkFailed(str(error)) from error
        try:
            return result.model_validate_json(text)
        except ValueError as error:
            raise FrameworkFailed(f"the result of the {name} is not valid: {error}") from error

    def finish(self, stored: StoredDelete) -> None:
        """Run a stored delete or a stored clear to its end."""
        if stored.system_task == "clear":
            document = ClearInput(dataset=self.dataset, nodes=stored.nodes)
            self.database.end_clear(stored, self._system("clear", document, ClearResult))
        else:
            document = DeleteInput(dataset=self.dataset, nodes=stored.nodes)
            self.database.end_delete(stored, self._system("delete", document, DeleteResult))
        self.notify()

    def _store(self, nodes: tuple[NodeRef, ...], system_task: Literal["delete", "clear"]) -> None:
        stored = StoredDelete(
            run=self.record.run, dataset=self.dataset.name, nodes=nodes, system_task=system_task
        )
        self.database.store_delete(stored)
        self.finish(stored)

    def apply(self, records: list[JobRecord]) -> None:
        """Start the apply on the job results of ``records``."""
        result = apply_results(self.database, self.runner, self.dataset, records)
        if result is None:
            return
        by_job = {record.job: record for record in records}
        for refusal in result.refused:
            record = by_job.get(refusal.job)
            if record is not None:
                self.refused[record.step] += 1
                self.refused_hashes.add(record.hash)
        self.notify()

    def _end_jobs(self, text: str, jobs: set[uuid.UUID] | None = None) -> None:
        """A run has ended only when each of its job records is ``done`` or ``failed``
        (docs/run-records.md): a job that the runner gave no end state fails. With
        ``jobs``, only these jobs: the ones of one call of the runner."""
        for record in self.database.job_records(self.record.run):
            if jobs is not None and record.job not in jobs:
                continue
            if record.state in ("submitted", "running"):
                update = JobUpdate(
                    job=record.job, state="failed", ended=datetime.now(UTC), error=text
                )
                self.database.update_job(update)

    # The calls of the runner ------------------------------------------------------

    def _pump(self, number: int, updates) -> None:
        """The thread of one call of the runner: its job updates go to the queue of
        the loop, then its end. An error of the runner goes to the loop as it is: an
        error that is no ``Exception`` ends the loop too."""
        try:
            for update in updates:
                self._events.put(("update", number, update))
        except BaseException as error:
            self._events.put(("error", number, error))
        finally:
            self._events.put(("end", number, None))

    def _start_jobs(self, jobs) -> None:
        number = self._calls = self._calls + 1
        self._batches[number] = {job.job for job in jobs}
        # The runner cancels its jobs when the user stops the run, and when the
        # loop fails.
        updates = self.runner.run(self.dataset, jobs, lambda: self._failed or self.stop())
        thread = threading.Thread(
            target=self._pump, args=(number, updates), name=f"runner {number}", daemon=True
        )
        thread.start()

    def _handle(self, event) -> bool:
        """Write one event of a call of the runner. True when the call has ended."""
        kind, number, value = event
        if kind == "update":
            self.database.update_job(value)
            self.notify()
            # The counts follow the jobs that end, at most every COUNTS_EVERY
            # seconds; the counts of the plan come after each apply.
            if value.state in ("done", "failed"):
                now = time.monotonic()
                if now - self._counted >= COUNTS_EVERY:
                    self._counted = now
                    self.write_counts()
            return False
        if kind == "error":
            self._failed = True
            if not isinstance(value, Exception):
                raise value  # the process is killed: nothing more runs
            if self.error is not None:
                return False  # the run has failed already: its text stays
            raise FrameworkFailed(f"the runner failed: {value}") from value
        jobs = self._batches.pop(number)
        text = "the runner gave no end state for the job"
        self._end_jobs(text if self.error is None else f"the run ended: {self.error}", jobs)
        return True

    def _wait(self, timeout: float | None = None) -> bool:
        """Write the events of the calls of the runner: the first one, waiting for it
        at most ``timeout`` seconds, then each one that is already there. True when a
        call of the runner has ended."""
        try:
            event = self._events.get(timeout=timeout)
        except queue.Empty:
            return False
        ended = self._handle(event)
        while True:
            try:
                event = self._events.get_nowait()
            except queue.Empty:
                return ended
            ended = self._handle(event) or ended

    def _wait_for_every_call(self, limit: float | None = None) -> None:
        """Write the events until each call of the runner has ended."""
        end = None if limit is None else time.monotonic() + limit
        while self._batches:
            if end is not None and time.monotonic() > end:
                return
            self._wait(timeout=0.5)

    def _waiting_results(self) -> list[JobRecord]:
        """The job results of this run that wait for their apply."""
        return [
            record
            for record in self.database.job_records(self.record.run)
            if record.state == "done" and not record.applied and record.to_apply is not None
        ]

    # One plan ---------------------------------------------------------------------

    def _can_start(self, job, mine: list[JobRecord], applied: set[str]) -> bool:
        """The loop starts a job with one hash one time in a run. One case starts a
        job again: the plan needs the data of a cleared node, and the earlier job of
        the run with this hash is applied."""
        earlier = [record for record in mine if record.hash == job.hash]
        if not earlier:
            return True
        last = earlier[-1]
        # A job that the loop started since the last delete or clear gave its data:
        # the loop does not start it again when the records still say that the data
        # is absent.
        return (
            last.state == "done"
            and last.applied
            and job.hash in applied
            and job.hash not in self.refused_hashes
            and job.hash not in self._last_started
        )

    def _system_plan(
        self, nodes: tuple[NodeRef, ...], system_task: Literal["delete", "clear"]
    ) -> str:
        """The delete or the clear of a plan. The loop then requests a new plan."""
        if (system_task, nodes) == self._ran:
            raise FrameworkFailed(f"a {system_task} changed nothing")
        self._ran = (system_task, nodes)
        self._store(nodes, system_task)
        return "system task"

    def one_plan(self) -> str | None:
        """Request one plan, and start what the loop can start from it. Returns
        ``"system task"`` when a delete or a clear ran, ``"jobs"`` when jobs started,
        ``"wait"`` when the plan holds a delete or a clear and a job runs or a job
        result waits, and None when the plan holds nothing that the loop can start."""
        database, name = self.database, self.dataset.name
        analysis = analyse(database, name, self.record.workflow, self.record.run)
        plan = self.plan = analysis.plan()
        self.write_counts()  # after each plan (docs/run-records.md, write 8)
        if plan.deletes or plan.clears:
            # A delete or a clear starts alone, and only when no job runs and no job
            # result waits: the jobs come from the plan that follows.
            if self._batches or self._waiting_results():
                return "wait"
            if plan.deletes:
                return self._system_plan(plan.deletes, "delete")
            return self._system_plan(plan.clears, "clear")
        mine = database.job_records(self.record.run)
        jobs = [job for job in plan.jobs if self._can_start(job, mine, analysis.applied)]
        if not jobs and self._ran is not None and self._last_started:
            # A delete or a clear ran after the last jobs: a job that they started can
            # start again when the plan needs the data of a cleared node.
            self._last_started = frozenset()
            jobs = [job for job in plan.jobs if self._can_start(job, mine, analysis.applied)]
        if not jobs:
            return None
        started = frozenset(job.hash for job in jobs)
        self._last_started = started if self._ran is not None else self._last_started | started
        self._ran = None
        database.add_jobs(
            [
                JobRecord(
                    run=job.run,
                    job=job.job,
                    hash=job.hash,
                    state="submitted",
                    step=job.step,
                    primary=NodeRef(path=job.primary.node.path, id=job.primary.node.id),
                    to_apply=JobToApply(job=job, outputs=analysis.outputs[job.hash]),
                )
                for job in jobs
            ]
        )
        self.notify()
        self._start_jobs(jobs)
        return "jobs"

    _failed: bool = False
    _ran: tuple | None = None  # the delete or the clear of the last plan
    _last_started: frozenset = frozenset()  # the jobs since the last delete or clear
    _calls: int = 0
    _counted: float = 0.0  # when the loop last wrote the counts after a job ended

    def write_counts(self) -> None:
        if self.plan is None:
            return
        mine = self.database.job_records(self.record.run)
        counts = [
            StepCounts(
                step=state.step,
                done=sum(one.step == state.step and one.state == "done" for one in mine),
                failed=sum(one.step == state.step and one.state == "failed" for one in mine),
                refused_changesets=self.refused[state.step],
                exist=state.exist,
                waiting=state.waiting,
                blocked=state.blocked,
                refused=state.refused,
                closed=state.closed,
            )
            for state in self.plan.steps
        ]
        self.database.write_counts(self.record.run, counts)
        self.notify()

    def _the_loop(self) -> None:
        """Plans, jobs and applies, until nothing runs, nothing waits and the plan
        holds nothing that the loop can start, or until the user stops the run."""
        plan_due = True
        while True:
            if self.stop():
                # The runner cancels its jobs; the next run starts the apply of the
                # jobs that ended.
                self._wait_for_every_call()
                return
            started = None
            if plan_due:
                plan_due = False
                started = self.one_plan()
                if started == "system task":
                    plan_due = True
                    continue
            if not self._batches:
                waiting = self._waiting_results()
                if waiting:
                    self.apply(waiting)
                    plan_due = True
                    continue
                if started is None:
                    return  # nothing runs, nothing waits, nothing to start
                if started == "wait":
                    raise FrameworkFailed("the plan waits for no job")
                continue  # the jobs that started: their call of the runner is there
            # A job runs: the loop waits for the runner, and starts the apply of what
            # ended. The timeout lets the loop see a stop of the user.
            ended = self._wait(timeout=0.5)
            waiting = self._waiting_results()
            if waiting and not self.stop():
                self.apply(waiting)
                plan_due = True
            plan_due = plan_due or ended

    def run(self) -> str:
        """The whole run. Returns the end state."""
        database, name = self.database, self.dataset.name
        self._events: queue.Queue = queue.Queue()
        self._batches: dict[int, set[uuid.UUID]] = {}
        try:
            # Before the first plan: a delete that started is finished, and the job
            # results with no apply are applied.
            for stored in database.stored_deletes(name):
                self.finish(stored)
            self.apply(database.unapplied(name))
            self._the_loop()
            if self.stop():
                state = "stopped"
            else:
                closed = self.plan is not None and all(step.closed for step in self.plan.steps)
                state = "complete" if closed else "incomplete"
            self.write_counts()
        except Exception as error:
            # Any error ends the run, with its text: a run that stays ``active``
            # locks the dataset. No job record stays ``submitted`` or ``running``:
            # the runner cancels its jobs, and the loop writes their end.
            framework = isinstance(error, FrameworkFailed)
            self.error = str(error) if framework else f"{type(error).__name__}: {error}"
            self.error_kind = "framework" if framework else "application"
            state, self._failed = "stopped", True
            with contextlib.suppress(Exception):
                self._wait_for_every_call(limit=60)  # the runner cancels its jobs
            with contextlib.suppress(Exception):
                self._end_jobs(f"the run ended: {self.error}")
        database.end_run(self.record.run, state, datetime.now(UTC), self.error, self.error_kind)
        self.notify()
        return state
