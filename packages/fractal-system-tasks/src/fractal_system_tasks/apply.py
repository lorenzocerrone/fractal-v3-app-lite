"""The apply: list the new nodes of a set of jobs, write their ledger lines and
create their node records. See docs/apply.md. For OME-Zarr 0.5.

The foreign node is not implemented: the reasons ``foreign_absent`` and
``foreign_hash`` are never given.
"""

from pathlib import Path

from fractal_disk.changes import NewNode, new_node, result_file
from fractal_disk.layout import Layout, layout_of
from fractal_disk.ledger import Ledger, LedgerWriter
from fractal_spec.models.apply.common import (
    ApplyInput,
    ApplyResult,
    JobToApply,
    Refusal,
    RefusalReason,
)
from fractal_spec.models.changeset.v0x import JobResult0x
from fractal_spec.models.ledger.common import JobLine, NodeLine
from fractal_spec.models.node.common import NodeRef
from fractal_spec.models.node.db import NodeRecord
from fractal_spec.models.run.common import ScanResult
from fractal_spec.models.task.common import Job, ProbeJob
from pydantic import ValidationError


def _record(node: NewNode, result: JobResult0x) -> NodeRecord:
    return NodeRecord(
        path=node.path,
        id=node.id,
        type=node.type,
        name=node.name,
        parent=node.parent,
        fractal=node.fractal,
        hash=node.hash,
        output=node.output,
        key=node.key,
        value=node.value,
        provenance=result.provenance,
        job_mark=result.job_mark,
    )


def _node_line(node: NewNode, job_hash: str) -> NodeLine:
    return NodeLine(
        line="node",
        hash=node.hash,
        state="data",
        job_hash=job_hash,
        output=node.output,
        key=node.key,
        path=node.path,
        id=node.id,
        type=node.type,
        name=node.name,
        parent=node.parent,
        fractal=node.fractal,
        value=node.value,
    )


class _Job:
    """The checks and the writes of one job of the apply input."""

    def __init__(
        self,
        layout: Layout,
        dataset: Path,
        writer: LedgerWriter,
        one: JobToApply,
        result: JobResult0x,
    ):
        self.layout = layout
        self.dataset, self.writer, self.one, self.result = dataset, writer, one, result
        self.ledger: Ledger = writer.ledger
        self.job = one.job
        self.exists = self.ledger.exists_at()
        self.parent_role: dict[tuple, str | None] = {}
        self.refused: list[Refusal] = []
        self.nodes: list[NewNode] = []
        for change in result.changesets:
            try:
                self.nodes.append(new_node(change, self.job))
            except ValueError as error:
                # A path that is not the path of a node: the job is not applied.
                place = NodeRef(path=getattr(change, "path", change.parent.path))
                self.refuse(place, "not_valid", str(error))

    def refuse(self, node: NodeRef, reason: RefusalReason, text: str) -> None:
        self.refused.append(Refusal(job=self.job.job, node=node, reason=reason, text=text))

    def check(self, node: NewNode, created: dict[tuple, str | None]) -> bool:
        """The checks that a job and a probe share: ``not_exact``, ``no_parent`` and
        ``not_valid``. True when the node passes."""
        predicted = self.one.outputs.get(node.output or "")
        if predicted is not None:
            given = (node.type, node.role, node.name, node.parent, node.hash)
            stated = (
                predicted.type,
                predicted.role,
                predicted.name,
                predicted.parent,
                predicted.hash,
            )
            if given != stated or (not node.auxiliary and node.path != predicted.path):
                text = f"{node.path} is not the node of the output {node.output}"
                self.refuse(node.node_ref, "not_exact", text)
                return False
        parent = (node.parent.path, node.parent.id)
        if node.parent.path == "." and node.parent.id is None:
            role = "dataset"
        elif parent in created:
            role = created[parent]
        elif parent in self.exists:
            role = self.exists[parent].fractal.role
        else:
            text = f"{node.parent.path} is not a node of the dataset"
            self.refuse(node.node_ref, "no_parent", text)
            return False
        self.parent_role[node.ref] = role
        if not node.auxiliary:
            try:
                why = self.layout.check_rule(
                    self.dataset,
                    node.role or "",
                    role or "",
                    node.parent.path,
                    node.path,
                    node.name,
                )
            except ValueError as error:
                why = str(error)
            if why is not None:
                self.refuse(node.node_ref, "not_valid", why)
                return False
        return True

    def check_exact(self) -> None:
        """An exact output has exactly one node."""
        for name, predicted in self.one.outputs.items():
            if sum(node.output == name for node in self.nodes) != 1:
                place = NodeRef(path=predicted.path or predicted.parent.path)
                self.refuse(place, "not_exact", f"the output {name} has not exactly one changeset")

    def list_and_line(self, node: NewNode) -> None:
        """List the node, and write its node line or its state line. Writes nothing
        when the list or the ledger holds it already."""
        if not node.auxiliary:
            self.layout.list_node(
                self.dataset,
                node.role or "",
                self.parent_role[node.ref] or "",
                node.parent.path,
                node.path,
                node.name,
                node.values,
            )
        if node.hash not in self.ledger.nodes:
            self.writer.write(_node_line(node, self.job.hash))
        elif self.ledger.state[node.hash] == "no_data":
            self.writer.state(node.hash, "data")

    def job_line(self) -> JobLine:
        line = JobLine(
            line="job",
            hash=self.job.hash,
            job_mark=self.result.job_mark,
            provenance=self.result.provenance,
            nodes=tuple(dict.fromkeys(node.hash for node in self.nodes)),
        )
        if self.ledger.jobs.get(self.job.hash) != line:
            self.writer.write(line)
        return line


def apply(apply_input: ApplyInput, work: str) -> ApplyResult:
    """Apply the job results of the jobs of ``apply_input``. The job result of a job
    is in ``<work>/results/<id of the run>/<id of the job>.json``."""
    layout = layout_of(apply_input.dataset.ome_zarr_version, "apply")
    dataset = Path(apply_input.dataset.folder)
    writer = LedgerWriter(dataset)
    records: list[NodeRecord] = []
    job_lines: list[JobLine] = []
    refused: list[Refusal] = []
    scans: list[ScanResult] = []
    results = []
    for one in apply_input.jobs:
        file = Path(result_file(work, one.job))
        if not file.exists():  # a job that fails has no job result
            continue
        try:
            results.append((one, _read_result(file, one.job)))
        except (ValueError, OSError) as error:
            # One job result that the apply cannot read refuses its job, and the
            # apply goes on with the others (S3).
            text = f"the job result of the job {one.job.job} is not valid: {error}"
            refused.append(
                Refusal(job=one.job.job, node=_place(one.job), reason="not_valid", text=text)
            )
    shared = _shared(results)
    for one, result in results:
        work_on = _Job(layout, dataset, writer, one, result)
        if isinstance(one.job, ProbeJob):
            scan = _apply_probe(work_on, records)
            if scan is not None:
                scans.append(scan)
        else:
            _apply_job(work_on, records, shared)
        if work_on.refused:
            refused += work_on.refused
        else:
            job_lines.append(work_on.job_line())
    return ApplyResult(
        records=tuple(records), jobs=tuple(job_lines), refused=tuple(refused), scans=tuple(scans)
    )


def _read_result(file: Path, job: Job | ProbeJob) -> JobResult0x:
    """The job result in ``file``. Raises ``ValueError`` with a short reason when the
    file does not hold the job result of ``job``."""
    try:
        result = JobResult0x.model_validate_json(file.read_bytes())
    except ValidationError as error:
        first = error.errors()[0]
        where = ".".join(str(part) for part in first["loc"])
        raise ValueError(f"{where}: {first['msg']}" if where else first["msg"]) from None
    if result.job_mark.job != job.job:
        raise ValueError(f"it holds the job mark of the job {result.job_mark.job}")
    return result


def _place(job: Job | ProbeJob) -> NodeRef:
    """The node that a refusal of a whole job names: its primary node, or the dataset
    for the job of a probe."""
    if isinstance(job, ProbeJob):
        return NodeRef(path=".")
    return NodeRef(path=job.primary.node.path, id=job.primary.node.id)


def _shared(results: list[tuple[JobToApply, JobResult0x]]) -> set[tuple]:
    """The node references that more than one job of the set names. The apply refuses
    each of these jobs (docs/apply.md): it checks the whole set before the first write,
    so the first job is not applied either."""
    named: dict[tuple, set] = {}
    for one, result in results:
        if isinstance(one.job, ProbeJob):
            continue
        for change in result.changesets:
            try:
                node = new_node(change, one.job)
            except ValueError:
                continue  # the job is refused for this changeset, see ``_Job``
            named.setdefault(node.ref, set()).add(one.job.job)
    return {ref for ref, jobs in named.items() if len(jobs) > 1}


def _apply_job(work: _Job, records: list[NodeRecord], shared: set[tuple]) -> None:
    # 1. Check every changeset. A job with one refusal is not applied.
    created: dict[tuple, str | None] = {}
    for node in work.nodes:
        if work.check(node, created):
            old = work.exists.get(node.ref)
            where = node.path if not node.auxiliary else f"{node.path} {node.id}"
            if old is not None and old.hash != node.hash:
                work.refuse(node.node_ref, "path_exists", f"a node exists at {where}")
            elif node.ref in shared:
                text = f"another job of the set names {where}"
                work.refuse(node.node_ref, "path_exists", text)
            elif node.ref in created:
                text = f"another changeset of the job creates {where}"
                work.refuse(node.node_ref, "path_exists", text)
        created[node.ref] = node.role
    if not work.refused:
        work.check_exact()
    if work.refused:
        return
    # 2. List, 3. ledger, 4. record. The job line is the last write of the job.
    for node in work.nodes:
        work.list_and_line(node)
        records.append(_record(node, work.result))


def _apply_probe(work: _Job, records: list[NodeRecord]) -> ScanResult | None:
    """A scan task returns every node that it sees, each time. So the apply compares
    each node with the ledger, by node reference and by hash."""
    job = work.job
    if not isinstance(job, ProbeJob):
        raise TypeError("the apply of a probe is for a probe job")
    listed = work.ledger.scan_list(job.scan)
    new, changed, same, created = [], [], 0, {}
    for node in work.nodes:
        old = work.exists.get(node.ref)
        where = node.path if not node.auxiliary else f"{node.path} {node.id}"
        if node.ref in created:
            # One node reference two times: the probe is not applied (S6).
            text = f"another changeset of the probe returns {where}"
            work.refuse(node.node_ref, "path_exists", text)
        elif old is not None and old.hash == node.hash:
            same += 1
        elif not work.check(node, created):
            pass
        elif old is None:
            new.append(node)
        elif old.hash in listed:
            changed.append(node)
        else:
            work.refuse(node.node_ref, "path_exists", f"a node exists at {where}")
        created[node.ref] = node.role
    if not work.refused:
        work.check_exact()
    if work.refused:
        return None  # a probe with one refusal is not applied
    replaced = set()
    for node in changed:
        # A changed node: the state gone for the old node, then the new node line.
        old = work.exists[node.ref]
        replaced.add(old.hash)
        work.writer.state(old.hash, "gone")
    for node in new + changed:
        work.list_and_line(node)
        records.append(_record(node, work.result))
    returned = {node.hash for node in work.nodes}
    not_seen = [
        NodeRef(path=line.path, id=line.id)
        for line in work.exists.values()
        if line.hash in listed - returned - replaced
    ]
    return ScanResult(
        scan=job.scan,
        new=tuple(node.node_ref for node in new),
        changed=tuple(node.node_ref for node in changed),
        same=same,
        not_seen=tuple(not_seen),
    )
