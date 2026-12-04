"""The delete and the clear. See docs/delete.md and docs/clear.md. For OME-Zarr 0.5.

Both write the ledger first, then the list, then the folder. Both can run again
with the same input.
"""

from pathlib import Path

from fractal_disk import v05
from fractal_disk.ledger import LedgerWriter
from fractal_hash import provenance_inputs
from fractal_spec.models.clear.common import ClearInput, ClearResult
from fractal_spec.models.delete.common import DeleteInput, DeleteResult
from fractal_spec.models.ledger.common import NodeLine
from fractal_spec.models.node.common import NodeRef


def _unlist(dataset: Path, exists: dict, line: NodeLine) -> None:
    """Remove the node from the list of the node that holds it."""
    if line.parent.path == ".":
        parent_role = "dataset"
    else:
        parent = exists.get((line.parent.path, line.parent.id))
        parent_role = parent.fractal.role if parent else ""
    v05.unlist_node(dataset, line.fractal.role, parent_role, line.parent.path, line.path, line.name)


def delete(delete_input: DeleteInput) -> DeleteResult:
    dataset = Path(delete_input.dataset.folder)
    writer = LedgerWriter(dataset)
    ledger = writer.ledger
    removed: dict[tuple, NodeRef] = {}
    gone: set[str] = set()

    def end(entry: NodeLine, write: bool = True) -> None:
        if write:
            writer.state(entry.hash, "gone")
        removed[(entry.path, entry.id)] = NodeRef(path=entry.path, id=entry.id)
        gone.add(entry.hash)

    for ref in delete_input.nodes:
        path = v05.safe(ref.path)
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
        if path == ".":
            raise ValueError("the dataset is not a node to delete")
        # 1. Ledger: the node, and each ledger entry inside the node.
        #    An entry that an earlier delete ended is in the result too, so that a
        #    delete that runs again gives the same delete result.
        for entry in ledger.inside(path, ended=True):
            end(entry, write=False)
        for entry in ledger.inside(path):
            end(entry)
        # 2. List, 3. folder.
        if line is None:
            # A missing node or unlisted data: no record names it.
            v05.unlist_path(dataset, path)
            v05.remove_folder(dataset, path)
        elif line.foreign:
            # The folder of a foreign node stays, without what the harness wrote.
            _unlist(dataset, exists, line)
            if v05.read_attributes(dataset, path) is not None:
                v05.write_block(dataset, path, None)
        else:
            _unlist(dataset, exists, line)
            v05.remove_folder(dataset, path)

    # A job is applied only while each of its nodes exists. A job that created no
    # node ends when a node that its provenance names is gone. A probe stays.
    job_hashes = [
        job.hash
        for job in ledger.jobs.values()
        if not hasattr(job.provenance, "scan")
        and (
            gone & set(job.nodes)
            or (not job.nodes and gone & set(provenance_inputs(job.provenance)))
        )
    ]
    return DeleteResult(removed=list(removed.values()), job_hashes=job_hashes)


def clear(clear_input: ClearInput) -> ClearResult:
    dataset = Path(clear_input.dataset.folder)
    writer = LedgerWriter(dataset)
    ledger = writer.ledger
    cleared: list[NodeRef] = []
    for ref in clear_input.nodes:
        path = v05.safe(ref.path)
        exists = ledger.exists_at()
        line = exists.get((path, ref.id))
        # An auxiliary node has no data, and the clear does nothing for a node that
        # has no data already.
        if line is None or ref.id is not None:
            continue
        had_data = ledger.state[line.hash] == "data"
        for entry in ledger.inside(path):
            if entry.type == "auxiliary":
                continue
            if ledger.state[entry.hash] == "data":
                writer.state(entry.hash, "no_data")
            cleared.append(NodeRef(path=entry.path))
        if not had_data:
            continue
        _unlist(dataset, exists, line)
        v05.remove_folder(dataset, path)
    return ClearResult(cleared=cleared)
