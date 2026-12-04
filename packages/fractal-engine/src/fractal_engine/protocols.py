"""What the loop needs from the server and from the runner. See docs/run-records.md
and docs/runner.md.

The engine opens no transaction: each write of ``Database`` is one whole operation.
"""

import uuid
from collections.abc import Callable, Iterator, Sequence
from datetime import datetime
from typing import Protocol

from fractal_spec.models.apply.common import ApplyResult
from fractal_spec.models.base import Model
from fractal_spec.models.clear.common import ClearResult
from fractal_spec.models.delete.common import DeleteResult
from fractal_spec.models.ledger.common import JobLine
from fractal_spec.models.node.db import DatasetRecord, NodeRecord
from fractal_spec.models.run.common import StepCounts
from fractal_spec.models.run.db import JobRecord, JobUpdate, StoredDelete
from fractal_spec.models.sync.common import ScanList
from fractal_spec.models.task.common import Job, ProbeJob

from fractal_engine.plan import Definitions


class FrameworkFailed(Exception):
    """A system task failed or cannot start, or the loop cannot reach the runner."""


class Runner(Protocol):
    """The runner of one place."""

    def run(
        self, dataset: DatasetRecord, jobs: Sequence[Job | ProbeJob], stop: Callable[[], bool]
    ) -> Iterator[JobUpdate]:
        """Start one process of the harness for each job. Gives each job update, until
        every job has ended. When ``stop`` says true, the runner cancels each job that
        has not ended: its last job update is ``failed`` with the text ``cancelled``."""

    def system_task(self, dataset: DatasetRecord, name: str, document: Model) -> str:
        """Run ``apply``, ``delete``, ``clear`` or ``sync`` to its end, and return the
        result as JSON. Raises ``FrameworkFailed``."""


class Database(Protocol):
    # What the loop reads.
    def dataset(self, name: str) -> DatasetRecord: ...
    def definitions(self, ome_zarr_version: str) -> Definitions: ...
    def node_records(self, dataset: str) -> list[NodeRecord]: ...
    def job_lines(self, dataset: str) -> list[JobLine]:
        """The job line of each applied job."""

    def scan_lists(self, dataset: str) -> list[ScanList]:
        """The list of each scan, with the job line of its last probe."""

    def stored_deletes(self, dataset: str) -> list[StoredDelete]: ...
    def job_records(self, run: uuid.UUID) -> list[JobRecord]: ...
    def unapplied(self, dataset: str) -> list[JobRecord]:
        """The job records of the dataset that are ``done`` and that no apply read."""

    # What the loop writes. The first write, "start a run", is of the server.
    def store_delete(self, stored: StoredDelete) -> None: ...
    def end_delete(self, stored: StoredDelete, result: DeleteResult) -> None:
        """Removes the node record of each removed node and of each stored node, the job
        line of each job that is no longer applied, and the stored delete. Adds the
        number of removed nodes to the run record."""

    def end_clear(self, stored: StoredDelete, result: ClearResult) -> None: ...
    def add_jobs(self, records: Sequence[JobRecord]) -> None: ...
    def update_job(self, update: JobUpdate) -> None: ...
    def end_apply(self, dataset: str, result: ApplyResult, read: Sequence[uuid.UUID]) -> None:
        """Stores the node records, the job lines and the lists of the scans, and marks
        each job record that the apply read."""

    def write_counts(self, run: uuid.UUID, counts: Sequence[StepCounts]) -> None: ...
    def end_run(self, run: uuid.UUID, state: str, time: datetime) -> None: ...
