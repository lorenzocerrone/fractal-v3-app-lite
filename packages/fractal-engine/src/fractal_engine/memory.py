"""A database in memory, with the nine writes of the loop. For tests and small tools.
The application has its own store."""

import uuid
from datetime import UTC, datetime

from fractal_spec.models.changeset.common import ProbeProvenance
from fractal_spec.models.ledger.common import JobLine
from fractal_spec.models.node.db import DatasetRecord, NodeRecord
from fractal_spec.models.run.common import RunRequest
from fractal_spec.models.run.db import JobRecord, RunRecord, StoredDelete
from fractal_spec.models.sync.common import ScanList, SyncResult
from fractal_spec.models.workflow.common import Workflow


class MemoryDatabase:
    def __init__(self, dataset: DatasetRecord, definitions):
        self._dataset, self._definitions = dataset, definitions
        self.records: dict[tuple, NodeRecord] = {}
        self.lines: dict[str, JobLine] = {}
        self.scans: dict[str, ScanList] = {}
        self.deletes: list[StoredDelete] = []
        self.jobs: dict[uuid.UUID, JobRecord] = {}
        self.runs: dict[uuid.UUID, RunRecord] = {}
        self.errors: dict[uuid.UUID, tuple] = {}  # the error and its kind, by run

    def start_run(self, workflow: Workflow) -> RunRecord:
        run = RunRecord(
            run=uuid.uuid4(),
            dataset=self._dataset.name,
            request=RunRequest(dataset=self._dataset.name),
            workflow=workflow,
            state="active",
            started=datetime.now(UTC),
        )
        self.runs[run.run] = run
        return run

    def sync(self, result: SyncResult) -> None:
        self.records = {(one.path, one.id): one for one in result.records}
        self.lines = {
            line.hash: line
            for line in result.jobs
            if not isinstance(line.provenance, ProbeProvenance)
        }
        self.scans = {scan.scan: scan for scan in result.scans}

    # Reads
    def dataset(self, name):
        return self._dataset

    def definitions(self, ome_zarr_version):
        return self._definitions

    def node_records(self, dataset):
        return list(self.records.values())

    def job_lines(self, dataset):
        return list(self.lines.values())

    def scan_lists(self, dataset):
        return list(self.scans.values())

    def stored_deletes(self, dataset):
        return list(self.deletes)

    def job_records(self, run):
        return [record for record in self.jobs.values() if record.run == run]

    def unapplied(self, dataset):
        return [
            record
            for record in self.jobs.values()
            if record.state == "done" and not record.applied and record.to_apply is not None
        ]

    # Writes
    def store_delete(self, stored):
        self.deletes.append(stored)

    def _remove(self, stored):
        self.deletes = [one for one in self.deletes if one != stored]

    def end_delete(self, stored, result):
        for ref in [*result.removed, *stored.nodes]:
            self.records.pop((ref.path, ref.id), None)
        for hash_ in result.job_hashes:
            self.lines.pop(hash_, None)
        self._remove(stored)
        if stored.run in self.runs:
            run = self.runs[stored.run]
            self.runs[run.run] = run.model_copy(
                update={"deleted": run.deleted + len(result.removed)}
            )

    def end_clear(self, stored, result):
        for ref in result.cleared:
            record = self.records.get((ref.path, ref.id))
            if record is not None:
                self.records[(ref.path, ref.id)] = record.model_copy(update={"state": "no_data"})
        self._remove(stored)

    def add_jobs(self, records):
        self.jobs |= {record.job: record for record in records}

    def update_job(self, update):
        record = self.jobs[update.job]
        change = {"state": update.state, "error": update.error}
        # A job update holds the state at the time of the request (v0.1.0a2).
        if update.started is not None:
            change["started"] = update.started
        if update.ended is not None:
            change["ended"] = update.ended
        self.jobs[update.job] = record.model_copy(update=change)

    def end_apply(self, dataset, result, read):
        for record in result.records:
            self.records[(record.path, record.id)] = record
        for line in result.jobs:
            if isinstance(line.provenance, ProbeProvenance):
                scan = line.provenance.scan
                old = self.scans[scan].nodes if scan in self.scans else ()
                nodes = sorted({*old, *line.nodes})
                self.scans[scan] = ScanList(scan=scan, probe=line, nodes=tuple(nodes))
            else:
                self.lines[line.hash] = line
        for job in read:
            if job in self.jobs:
                self.jobs[job] = self.jobs[job].model_copy(
                    update={"applied": True, "to_apply": None}
                )

    def write_counts(self, run, counts):
        self.runs[run] = self.runs[run].model_copy(update={"counts": tuple(counts)})

    def end_run(self, run, state, time, error=None, kind=None):
        self.runs[run] = self.runs[run].model_copy(update={"state": state, "ended": time})
        self.errors[run] = (error, kind)
