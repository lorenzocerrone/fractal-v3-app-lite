"""What the loop needs from the server and from the runner. See docs/run-records.md
and docs/runner.md.

The engine opens no transaction: each write of ``Database`` is one whole operation.
"""

import uuid
from collections.abc import Callable, Iterator, Sequence
from datetime import datetime
from typing import Any, Protocol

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
        has not ended: its last job update is ``failed`` with the text ``cancelled``.

        The loop reads the updates of a call in a thread of its own, and makes a new
        call while earlier ones still give updates: the jobs of a later plan run next
        to the jobs of an earlier one. ``system_task`` can be called while a call of
        ``run`` gives updates."""
        ...

    def system_task(self, dataset: DatasetRecord, name: str, document: Model) -> str:
        """Run ``apply``, ``delete``, ``clear`` or ``sync`` to its end, and return the
        result as JSON. Raises ``FrameworkFailed``."""
        ...

    # The engine calls the two methods above. The server calls the ones below: for a
    # job that a run left when the server stopped, for the log of a job, and when a
    # task package is registered (docs/runner.md, docs/server.md).

    def state(self, dataset: DatasetRecord, run: uuid.UUID, job: uuid.UUID) -> JobUpdate:
        """The state of a job, also of one that the runner started before a restart:
        ``running``, or an end state. The runner always returns an end state for a
        job whose process no longer exists."""
        ...

    def cancel(self, dataset: DatasetRecord, run: uuid.UUID, job: uuid.UUID) -> JobUpdate:
        """End a job, also one that the runner started before a restart, and return
        its end state."""
        ...

    def log(self, dataset: DatasetRecord | str, job: uuid.UUID | str) -> str:
        """What the task of a job printed."""
        ...

    def log_part(
        self, dataset: DatasetRecord | str, job: uuid.UUID | str, start: int | None = None
    ) -> dict:
        """A part of the log of a job from the byte ``start``, or its last part: a
        dict with ``text``, ``start``, ``end``, ``size`` and ``harness``."""
        ...

    def open_viewer(self, dataset: DatasetRecord, path: str) -> int:
        """Start a viewer on the node at ``path`` of a dataset, and return at once."""
        ...

    def serve(self, dataset: DatasetRecord, origins: Sequence[str] = ()) -> str:
        """Give the files of a dataset to a viewer in a page: start a read-only
        server of them at the place of the dataset, or find the one that runs, and
        return its address, which holds a token. A file of the dataset is at
        ``<address>/<path>``. Only a page of ``origins`` reads an answer."""
        ...

    def stop_serving(self, dataset: DatasetRecord | str) -> bool:
        """End the server of the files of a dataset. False when none runs."""
        ...

    def folders(self, path: str | None = None, hidden: bool = False) -> dict:
        """The folders inside a folder of the place, for a user who chooses the
        folder of a dataset: a dict with ``path``, ``parent``, ``home``, ``exists``,
        ``folder``, ``dataset``, ``entries``, ``folders``, ``more`` and ``error``.
        The runner reads names, and opens no file."""
        ...

    def environment_status(self, packages: Sequence[tuple[str, str]] = ()) -> dict:
        """Where the tasks of each package run, for a person who manages the task
        packages: a dict with ``default``, ``packages`` (one entry for each pair of
        a name and a version, in the order given) and ``found`` (the commands of
        the place that print the manifest of a task package). The runner starts
        nothing to find them."""
        ...

    def command(self, arguments: Sequence[str], task: Any = None) -> str:
        """Run a command of the environment of a task package to its end, and return
        what it prints."""
        ...

    def refuses(self, command: object, task: Any = None) -> str | None:
        """Why the runner starts no job with this command of a task, or None."""
        ...


class Database(Protocol):
    # What the loop reads.
    def dataset(self, name: str) -> DatasetRecord: ...
    def definitions(self, ome_zarr_version: str) -> Definitions: ...
    def node_records(self, dataset: str) -> list[NodeRecord]: ...
    def job_lines(self, dataset: str) -> list[JobLine]:
        """The job line of each applied job."""
        ...

    def scan_lists(self, dataset: str) -> list[ScanList]:
        """The list of each scan, with the job line of its last probe."""
        ...

    def stored_deletes(self, dataset: str) -> list[StoredDelete]: ...
    def job_records(self, run: uuid.UUID) -> list[JobRecord]: ...
    def unapplied(self, dataset: str) -> list[JobRecord]:
        """The job records of the dataset that are ``done`` and that no apply read."""
        ...

    # What the loop writes. The first write, "start a run", is of the server.
    def store_delete(self, stored: StoredDelete) -> None: ...
    def end_delete(self, stored: StoredDelete, result: DeleteResult) -> None:
        """Removes the node record of each removed node and of each stored node, the job
        line of each job that is no longer applied, and the stored delete. Adds the
        number of removed nodes to the run record."""
        ...

    def end_clear(self, stored: StoredDelete, result: ClearResult) -> None: ...
    def add_jobs(self, records: Sequence[JobRecord]) -> None: ...
    def update_job(self, update: JobUpdate) -> None: ...
    def end_apply(self, dataset: str, result: ApplyResult, read: Sequence[uuid.UUID]) -> None:
        """Stores the node records, the job lines and the lists of the scans, and marks
        each job record that the apply read."""
        ...

    def write_counts(self, run: uuid.UUID, counts: Sequence[StepCounts]) -> None: ...
    def end_run(
        self,
        run: uuid.UUID,
        state: str,
        time: datetime,
        error: str | None = None,
        kind: str | None = None,
    ) -> None:
        """End a run, with its error and the kind of the error in the same write: a
        reader never sees a run that stopped with an error and no text."""
        ...
