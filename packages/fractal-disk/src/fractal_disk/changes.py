"""What a changeset says about its new node: the node reference, the type, the role,
the name and the hash. The harness and the apply read a changeset in the same way.

See docs/changeset.md and docs/node.md, "The hash".
"""

from dataclasses import dataclass
from pathlib import Path

from fractal_hash import node_hash, scan_node_hash
from fractal_spec.models.changeset.common import (
    AddValue,
    JobMark,
    JobProvenance,
    PrimaryHash,
    ProbeProvenance,
)
from fractal_spec.models.changeset.v0x import AddNode0x
from fractal_spec.models.node.common import FractalTrait, NodeRef
from fractal_spec.models.task.common import Job, ProbeJob

from fractal_disk.v05 import ROLE_OF, safe


@dataclass(frozen=True)
class NewNode:
    path: str
    id: str | None
    type: str
    role: str | None
    name: str
    values: dict
    value: dict | None
    parent: NodeRef
    output: str | None
    key: str | None
    hash: str

    @property
    def ref(self) -> tuple[str, str | None]:
        return (self.path, self.id)

    @property
    def node_ref(self) -> NodeRef:
        return NodeRef(path=self.path, id=self.id)

    @property
    def fractal(self) -> FractalTrait:
        return FractalTrait(role=self.role, values=self.values)

    @property
    def auxiliary(self) -> bool:
        return self.id is not None


def new_node(change: AddNode0x | AddValue, job: Job | ProbeJob) -> NewNode:
    """The new node of a 0.5 changeset of ``job``. Each path is the safe path, and
    not the path as the changeset writes it: the hash, the list, the ledger and the
    record of a node hold one path for one folder. Raises ``ValueError`` for a path
    that is not the path of a node of the dataset."""
    probe = isinstance(job, ProbeJob)
    exact = change.output in job.exact
    dataset = Path(job.dataset_folder)
    parent = NodeRef(path=safe(dataset, change.parent.path), id=change.parent.id)
    if isinstance(change, AddValue):
        path, id = parent.path, f"{change.output}/{change.key}"
        type, role, name = "auxiliary", change.fractal.role, change.key
        values, value = dict(change.fractal.values), dict(change.value)
        # The path key of an auxiliary node is the folder of its parent with its id.
        key = None if exact else f"{path}/{id}"
    else:
        path, id = safe(dataset, change.path), None
        type = role = ROLE_OF[change.type]
        name, values, value = change.name, dict(change.values), None
        key = None if exact else path
    if probe:
        # A node of a scan takes its hash from the node, and not from a job.
        hash_ = scan_node_hash(type, role, name, path, value)
        if isinstance(change, AddValue):
            key = change.key
    else:
        hash_ = node_hash(job.hash, change.output, key)
    return NewNode(path, id, type, role, name, values, value, parent, change.output, key, hash_)


def provenance_of(job: Job | ProbeJob) -> JobProvenance | ProbeProvenance:
    """The provenance that every new node of the job states. The provenance is the job."""
    if isinstance(job, ProbeJob):
        return ProbeProvenance(scheme=1, scan=job.scan, task=job.task, parameters=job.parameters)
    hashes = {}
    for name, node in job.secondary.items():
        if isinstance(node, tuple):
            hashes[name] = tuple(one.hash for one in node)
        else:
            hashes[name] = None if node is None else node.hash
    return JobProvenance(
        scheme=1,
        task=job.task,
        parameters=job.parameters,
        primary=PrimaryHash(name=job.primary.name, node=job.primary.node.hash),
        secondary=hashes,
    )


def job_mark_of(job: Job | ProbeJob) -> JobMark:
    return JobMark(run=job.run, job=job.job)


def read_job(document: dict) -> Job | ProbeJob:
    """A job of a step, or the job of a probe, which names its scan."""
    return (ProbeJob if "scan" in document else Job).model_validate(document)


def result_file(work: str, job: Job | ProbeJob) -> str:
    """Where the job result of a job is until its apply: the apply finds it from the id
    of the run and the id of the job."""
    return f"{work}/results/{job.run}/{job.job}.json"
