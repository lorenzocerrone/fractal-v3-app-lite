"""The loop: the order of one run. See docs/run.md, "The loop", and
docs/run-records.md.

The loop requests a plan at the start and after each delete, each clear and each apply.
A plan with a delete or a clear starts only that: the jobs come from the plan that
follows. This loop waits for every job of a plan before the apply, so no job runs and
no job result waits when a delete or a clear starts. The loop holds no state that the
next run needs: the records are in the database.
"""

import contextlib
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

    def _end_jobs(self, text: str) -> None:
        """A run has ended only when each of its job records is ``done`` or ``failed``
        (docs/run-records.md): a job that the runner gave no end state fails."""
        for record in self.database.job_records(self.record.run):
            if record.state in ("submitted", "running"):
                update = JobUpdate(
                    job=record.job, state="failed", ended=datetime.now(UTC), error=text
                )
                self.database.update_job(update)

    # One plan ---------------------------------------------------------------------

    def _can_start(self, job, mine: list[JobRecord], applied: set[str]) -> bool:
        """The loop starts a job with one hash one time in a run. One case starts a
        job again: the plan needs the data of a cleared node, and the earlier job of
        the run with this hash is applied."""
        earlier = [record for record in mine if record.hash == job.hash]
        if not earlier:
            return True
        last = earlier[-1]
        # A job that the last plan with jobs started gave its data: the loop does not start it
        # again when the records still say that the data is absent.
        return (
            last.state == "done"
            and last.applied
            and job.hash in applied
            and job.hash not in self.refused_hashes
            and job.hash not in self._last_started
        )

    def _system_plan(
        self, nodes: tuple[NodeRef, ...], system_task: Literal["delete", "clear"]
    ) -> bool:
        """The delete or the clear of a plan. The loop then requests a new plan."""
        if (system_task, nodes) == self._ran:
            raise FrameworkFailed(f"a {system_task} changed nothing")
        self._ran = (system_task, nodes)
        self._store(nodes, system_task)
        return True

    def one_plan(self) -> bool:
        """Request one plan, and start what the loop can start from it: the delete, or
        the clear, or the jobs with their apply. False when the plan holds nothing that
        the loop can start."""
        database, name = self.database, self.dataset.name
        analysis = analyse(database, name, self.record.workflow, self.record.run)
        plan = self.plan = analysis.plan()
        self.write_counts()  # after each plan (docs/run-records.md, write 8)
        # A delete or a clear starts alone: the jobs come from the plan that follows.
        # No job runs and no job result waits here, see the end of this function.
        if plan.deletes:
            return self._system_plan(plan.deletes, "delete")
        if plan.clears:
            return self._system_plan(plan.clears, "clear")
        mine = database.job_records(self.record.run)
        jobs = [job for job in plan.jobs if self._can_start(job, mine, analysis.applied)]
        if not jobs and self._ran is not None and self._last_started:
            # A delete or a clear ran after the last jobs: a job that they started can
            # start again when the plan needs the data of a cleared node.
            self._last_started = frozenset()
            jobs = [job for job in plan.jobs if self._can_start(job, mine, analysis.applied)]
        if not jobs:
            return False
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
        # The runner cancels its jobs when the user stops the run, and when the
        # loop fails in the middle of the job updates.
        updates = self.runner.run(self.dataset, jobs, lambda: self._failed or self.stop())
        try:
            for update in updates:
                database.update_job(update)
                self.notify()
        except Exception as error:  # the loop cannot reach the runner
            self._failed = True
            with contextlib.suppress(Exception):
                getattr(updates, "close", lambda: None)()  # the runner ends its jobs
            raise FrameworkFailed(f"the runner failed: {error}") from error
        self._end_jobs("the runner gave no end state for the job")
        if self.stop():
            return False  # the next run starts the apply of the jobs that ended
        started = {job.job for job in jobs}
        self._last_started = frozenset(job.hash for job in jobs)
        self.apply(
            [
                record
                for record in database.job_records(self.record.run)
                if record.job in started and record.state == "done" and not record.applied
            ]
        )
        return True

    _failed: bool = False
    _ran: tuple | None = None  # the delete or the clear of the last plan
    _last_started: frozenset = frozenset()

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

    def run(self) -> str:
        """The whole run. Returns the end state."""
        database, name = self.database, self.dataset.name
        try:
            # Before the first plan: a delete that started is finished, and the job
            # results with no apply are applied.
            for stored in database.stored_deletes(name):
                self.finish(stored)
            self.apply(database.unapplied(name))
            while not self.stop() and self.one_plan():
                pass
            if self.stop():
                state = "stopped"
            else:
                closed = self.plan is not None and all(step.closed for step in self.plan.steps)
                state = "complete" if closed else "incomplete"
            self.write_counts()
        except Exception as error:
            # Any error ends the run, with its text: a run that stays ``active``
            # locks the dataset. No job record stays ``submitted`` or ``running``.
            framework = isinstance(error, FrameworkFailed)
            self.error = str(error) if framework else f"{type(error).__name__}: {error}"
            state, self._failed = "stopped", True
            with contextlib.suppress(Exception):
                self._end_jobs(f"the run ended: {self.error}")
        database.end_run(self.record.run, state, datetime.now(UTC))
        self.notify()
        return state
