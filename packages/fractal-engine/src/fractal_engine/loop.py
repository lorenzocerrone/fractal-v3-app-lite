"""The loop: the order of one run. See docs/run.md, "The round", and
docs/run-records.md.

A round is plan, delete, clear, jobs, apply. This loop waits for every job of a round
before the apply. The loop holds no state that the next run needs: the records are in
the database.
"""

import contextlib
from collections import Counter
from collections.abc import Callable
from datetime import UTC, datetime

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

    def _store(self, nodes: tuple[NodeRef, ...], system_task: str) -> None:
        stored = StoredDelete(
            run=self.record.run, dataset=self.dataset.name, nodes=nodes, system_task=system_task
        )
        self.database.store_delete(stored)
        self.finish(stored)

    def apply(self, records: list[JobRecord]) -> None:
        """Start the apply on the job results of ``records``."""
        records = [record for record in records if record.to_apply is not None]
        if not records:
            return
        document = ApplyInput(dataset=self.dataset, jobs=[record.to_apply for record in records])
        result = self._system("apply", document, ApplyResult)
        self.database.end_apply(self.dataset.name, result, [record.job for record in records])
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
                    job=record.job, state="failed", time=datetime.now(UTC), error=text
                )
                self.database.update_job(update)

    # The round --------------------------------------------------------------------

    def _can_start(self, job, mine: list[JobRecord], applied: set[str]) -> bool:
        """The loop starts a job with one hash one time in a run. One case starts a
        job again: the plan needs the data of a cleared node, and the earlier job of
        the run with this hash is applied."""
        earlier = [record for record in mine if record.hash == job.hash]
        if not earlier:
            return True
        last = earlier[-1]
        # A job that the last round started gave its data: the loop does not start it
        # again when the records still say that the data is absent.
        return (
            last.state == "done"
            and last.applied
            and job.hash in applied
            and job.hash not in self.refused_hashes
            and job.hash not in self._last_round
        )

    def round(self) -> bool:
        """One round. False when the plan holds nothing that the loop can start."""
        database, name = self.database, self.dataset.name
        analysis = analyse(database, name, self.record.workflow, self.record.run)
        plan = self.plan = analysis.plan()
        mine = database.job_records(self.record.run)
        jobs = [job for job in plan.jobs if self._can_start(job, mine, analysis.applied)]
        if not (plan.deletes or plan.clears or jobs):
            return False
        if not jobs and (plan.deletes, plan.clears) == self._before:
            raise FrameworkFailed("a delete or a clear changed nothing")
        self._before = (plan.deletes, plan.clears)
        self._last_round = set()
        if plan.deletes:
            self._store(plan.deletes, "delete")
        if plan.clears:
            self._store(plan.clears, "clear")
        if jobs:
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
            self._last_round = {job.hash for job in jobs}
            self.apply(
                [
                    record
                    for record in database.job_records(self.record.run)
                    if record.job in started and record.state == "done" and not record.applied
                ]
            )
        self.write_counts()
        return True

    _failed: bool = False
    _before: tuple = ((), ())
    _last_round: frozenset = frozenset()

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
            while not self.stop() and self.round():
                pass
            if self.stop():
                state = "stopped"
            else:
                closed = all(step.closed for step in self.plan.steps)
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
