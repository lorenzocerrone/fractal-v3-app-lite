"""The sync: read the dataset on disk and return what the server stores about it.
See docs/sync.md. For OME-Zarr 0.5.
"""

from pathlib import Path

from fractal_disk import v05
from fractal_disk.errors import Refused
from fractal_disk.ledger import LedgerWriter
from fractal_hash import DATASET_HASH, provenance_hash, provenance_inputs
from fractal_spec.models.changeset.common import ProbeProvenance
from fractal_spec.models.changeset.v0x import FractalBlock0x
from fractal_spec.models.ledger.common import JobLine, NodeLine
from fractal_spec.models.node.common import FractalTrait, NodeRef
from fractal_spec.models.node.db import NodeRecord
from fractal_spec.models.sync.common import ScanList, SyncInput, SyncResult
from pydantic import ValidationError


def sync(sync_input: SyncInput) -> SyncResult:
    record = sync_input.dataset
    if record.ome_zarr_version != "0.5":
        raise Refused(f"this sync is for OME-Zarr 0.5, not {record.ome_zarr_version}")
    dataset = Path(record.folder)
    # The sync writes the document of a new dataset: only when the folder has none.
    # A document that the sync cannot read stays as it is, and the sync writes nothing.
    file = dataset / v05.DATASET_DOCUMENT
    if not file.exists() and not file.is_symlink():
        dataset.mkdir(parents=True, exist_ok=True)
        v05.write_dataset_document(dataset, record.name)
    elif not isinstance(v05.read_dataset_document(dataset), dict):
        raise Refused(
            f"{file} is not a JSON document. The sync changes no file that it cannot "
            "read: repair the file, and start the sync again."
        )

    root = NodeRecord(path=".", type="collection", name=record.name, hash=DATASET_HASH)
    records: dict[tuple, NodeRecord] = {(".", None): root}
    missing: list[NodeRef] = []
    listed: set[str] = set()

    # 1. Follow the lists, from each node to the nodes that it lists.
    def follow(role: str, path: str) -> None:
        for _, name, child in v05.listed_in(dataset, role, path):
            try:
                child = v05.safe(dataset, child)
            except ValueError:
                # The list names a path that is not the path of a node: a link, or a
                # path out of the dataset. The sync reads nothing there, names the
                # entry as missing, and goes on.
                missing.append(NodeRef(path=child))
                continue
            listed.add(child)
            attributes = v05.read_attributes(dataset, child)
            if attributes is None:
                missing.append(NodeRef(path=child))  # a listed node with no document
                continue
            try:
                block = FractalBlock0x.model_validate(attributes.get("fractal"))
            except ValidationError:
                continue  # no job created the node: the framework does not know it
            records[(child, None)] = NodeRecord(
                path=child,
                type=block.role,
                name=name,
                parent=NodeRef(path=path),
                fractal=FractalTrait(role=block.role, values=block.values),
                hash=block.hash,
                output=block.output,
                key=block.key,
                foreign=block.foreign,
                provenance=block.provenance,
                job_mark=block.job_mark,
            )
            follow(block.role, child)

    follow("dataset", ".")

    # 2. The ledger. A node with a document and no ledger entry gets its lines.
    writer = LedgerWriter(dataset)
    ledger = writer.ledger
    documents = [
        (one, one.provenance, one.job_mark)
        for one in records.values()
        if one.provenance is not None and one.job_mark is not None
    ]
    for one, provenance, job_mark in documents:
        job_hash = provenance_hash(provenance)
        if one.hash not in ledger.nodes:
            fields = one.model_dump(exclude={"provenance", "job_mark", "state"})
            writer.write(NodeLine(line="node", state="data", job_hash=job_hash, **fields))
        if job_hash not in ledger.jobs:
            same_job = tuple(
                other.hash for other, its, _ in documents if provenance_hash(its) == job_hash
            )
            writer.write(
                JobLine(
                    line="job",
                    hash=job_hash,
                    job_mark=job_mark,
                    provenance=provenance,
                    nodes=same_job,
                )
            )

    # 3. An auxiliary node and a node with no data have no document: the ledger
    #    holds them. The sync returns one only when it returns its parent.
    found = True
    while found:
        found = False
        for line in ledger.nodes.values():
            ref, state = (line.path, line.id), ledger.state[line.hash]
            job = ledger.jobs.get(line.job_hash)
            if ref in records or job is None or (line.parent.path, line.parent.id) not in records:
                continue
            if state == "gone" or (line.type != "auxiliary" and state != "no_data"):
                continue
            fields = line.model_dump(exclude={"line", "job_hash", "state"})
            records[ref] = NodeRecord(
                **fields, state=state, provenance=job.provenance, job_mark=job.job_mark
            )
            found = True

    # 4. The applied jobs and the scans.
    hashes = {one.hash for one in records.values()}
    jobs = [
        job
        for job in ledger.jobs.values()
        if not isinstance(job.provenance, ProbeProvenance)
        and set(job.nodes or provenance_inputs(job.provenance)) <= hashes
    ]
    scans = [
        ScanList(scan=scan, probe=probe, nodes=tuple(sorted(ledger.scan_list(scan) & hashes)))
        for scan, probe in ledger.last_probes().items()
    ]
    return SyncResult(
        records=tuple(records.values()),
        jobs=tuple(jobs),
        scans=tuple(scans),
        missing=tuple(missing),
        unlisted=tuple(v05.unlisted(dataset, listed)),
    )
