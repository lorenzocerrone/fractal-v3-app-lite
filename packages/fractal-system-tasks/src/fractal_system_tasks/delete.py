"""The delete and the clear. See docs/delete.md and docs/clear.md. For OME-Zarr 0.5.

Both write the ledger first, then the list, then the folder. Both can run again
with the same input.
"""

from pathlib import Path

from fractal_disk.errors import Refused
from fractal_disk.layout import Layout, layout_of
from fractal_disk.ledger import LedgerWriter
from fractal_hash import provenance_inputs
from fractal_spec.models.changeset.common import ProbeProvenance
from fractal_spec.models.clear.common import ClearInput, ClearResult
from fractal_spec.models.delete.common import DeleteInput, DeleteResult
from fractal_spec.models.ledger.common import NodeLine
from fractal_spec.models.node.common import NodeRef
from fractal_spec.models.node.db import DatasetRecord


def _unlist(layout: Layout, dataset: Path, exists: dict, line: NodeLine) -> None:
    """Remove the node from the list of the node that holds it."""
    if line.parent.path == ".":
        parent_role = "dataset"
    else:
        parent = exists.get((line.parent.path, line.parent.id))
        parent_role = parent.fractal.role if parent else ""
    role = line.fractal.role or ""
    layout.unlist_node(dataset, role, parent_role or "", line.parent.path, line.path, line.name)


def _safe_paths(layout: Layout, dataset: Path, nodes, what: str) -> list[str]:
    """The safe path of each node of the input. The check of every node comes before
    the first write, so an input that is refused changes nothing."""
    try:
        paths = [layout.safe(dataset, ref.path) for ref in nodes]
    except ValueError as error:
        raise Refused(str(error)) from None
    if any(path == "." and ref.id is None for path, ref in zip(paths, nodes, strict=True)):
        raise Refused(f"the dataset is not a node to {what}")
    return paths


def _layout(record: DatasetRecord, what: str) -> Layout:
    """The layout of the version of the dataset; ``Refused`` before the first write
    for a version that the disk side does not read (S5)."""
    return layout_of(record.ome_zarr_version, what)


def delete(delete_input: DeleteInput) -> DeleteResult:
    layout = _layout(delete_input.dataset, "delete")
    dataset = Path(delete_input.dataset.folder)
    paths = _safe_paths(layout, dataset, delete_input.nodes, "delete")
    writer = LedgerWriter(dataset)
    ledger = writer.ledger
    removed: dict[tuple, NodeRef] = {}
    gone: set[str] = set()

    def end(entry: NodeLine, write: bool = True) -> None:
        if write:
            writer.state(entry.hash, "gone")
        removed[(entry.path, entry.id)] = NodeRef(path=entry.path, id=entry.id)
        gone.add(entry.hash)

    for ref, path in zip(delete_input.nodes, paths, strict=True):
        exists = ledger.exists_at()
        line = exists.get((path, ref.id))
        if ref.id is not None:
            # An auxiliary node has no list entry and no folder.
            if line is not None:
                end(line)
            for entry in ledger.ended:
                if (entry.path, entry.id) == (path, ref.id):
                    end(entry, write=False)
            continue
        # 1. Ledger: the node, and each ledger entry inside the node.
        #    An entry that an earlier delete ended is in the result too, so that a
        #    delete that runs again gives the same delete result.
        inside = ledger.inside(path, ended=True) + ledger.inside(path)
        for entry in ledger.inside(path, ended=True):
            end(entry, write=False)
        for entry in ledger.inside(path):
            end(entry)
        # 2. List, 3. folder.
        if line is None:
            # A missing node, unlisted data, or a folder that is no node and holds
            # nodes: a list outside the folder can name a node inside it (S8).
            for entry in inside:
                above = entry.parent.path
                if entry.id is None and above != path and not above.startswith(f"{path}/"):
                    _unlist(layout, dataset, exists, entry)
            layout.unlist_path(dataset, path)
            layout.remove_folder(dataset, path)
        elif line.foreign:
            # The folder of a foreign node stays, without what the harness wrote.
            _unlist(layout, dataset, exists, line)
            if layout.read_attributes(dataset, path) is not None:
                layout.write_block(dataset, path, None)
        else:
            _unlist(layout, dataset, exists, line)
            layout.remove_folder(dataset, path)

    # A job is applied only while each of its nodes exists. A job that created no
    # node ends when a node that its provenance names is gone. A probe stays.
    job_hashes = [
        job.hash
        for job in ledger.jobs.values()
        if not isinstance(job.provenance, ProbeProvenance)
        and (
            gone & set(job.nodes)
            or (not job.nodes and gone & set(provenance_inputs(job.provenance)))
        )
    ]
    return DeleteResult(removed=tuple(removed.values()), job_hashes=tuple(job_hashes))


def clear(clear_input: ClearInput) -> ClearResult:
    layout = _layout(clear_input.dataset, "clear")
    dataset = Path(clear_input.dataset.folder)
    paths = _safe_paths(layout, dataset, clear_input.nodes, "clear")
    writer = LedgerWriter(dataset)
    ledger = writer.ledger
    cleared: list[NodeRef] = []
    for ref, path in zip(clear_input.nodes, paths, strict=True):
        exists = ledger.exists_at()
        line = exists.get((path, ref.id))
        # An auxiliary node has no data.
        if line is None or ref.id is not None:
            continue
        for entry in ledger.inside(path):
            if entry.type == "auxiliary":
                continue
            if ledger.state[entry.hash] == "data":
                writer.state(entry.hash, "no_data")
            cleared.append(NodeRef(path=entry.path))
        # 2. List, 3. folder: also for a node that has no data already. A clear that
        #    stopped after its ledger write left them, and both steps change nothing
        #    when the list and the folder are gone.
        _unlist(layout, dataset, exists, line)
        layout.remove_folder(dataset, path)
    return ClearResult(cleared=tuple(cleared))
