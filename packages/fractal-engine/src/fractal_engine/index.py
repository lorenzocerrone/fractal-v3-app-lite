"""Indexes over the node records. The engine reads the node records, and opens no
file of the dataset."""

from collections import defaultdict
from collections.abc import Iterable

from fractal_hash import provenance_hash, provenance_inputs
from fractal_spec.models.changeset.common import JobProvenance
from fractal_spec.models.node.db import NodeRecord

Ref = tuple[str, str | None]


class RecordsNotValid(ValueError):
    """The node records are not a tree: a node is above itself. The engine gives no
    plan for such records."""


def ref_of(record: NodeRecord) -> Ref:
    return (record.path, record.id)


def in_order(records: Iterable[NodeRecord]) -> list[NodeRecord]:
    """A list of nodes with no node twice, in the order of the paths and then of the ids."""
    unique = {ref_of(record): record for record in records}
    return [unique[ref] for ref in sorted(unique, key=lambda ref: (ref[0], ref[1] or ""))]


class Records:
    def __init__(self, records: Iterable[NodeRecord]):
        self.all = list(records)
        self.by_ref: dict[Ref, NodeRecord] = {ref_of(record): record for record in self.all}
        self.by_hash: dict[str, NodeRecord] = {record.hash: record for record in self.all}
        self.children: dict[Ref, list[NodeRecord]] = defaultdict(list)
        self.derived: dict[str, list[NodeRecord]] = defaultdict(list)  # by the hash of an input
        self.job_of: dict[str, str] = {}  # the hash of the job of each node of a job
        self.of_job: dict[str, list[NodeRecord]] = defaultdict(list)
        self._hashes: dict[str, str] = {}
        for record in self.all:
            self._add(record)

    def _add(self, record: NodeRecord) -> None:
        if record.parent is not None:
            self.children[(record.parent.path, record.parent.id)].append(record)
        if isinstance(record.provenance, JobProvenance):
            for used in provenance_inputs(record.provenance):
                self.derived[used].append(record)
            # Every node of a job has the same provenance: compute its hash one time.
            text = record.provenance.model_dump_json()
            if text not in self._hashes:
                self._hashes[text] = provenance_hash(record.provenance)
            self.job_of[record.hash] = self._hashes[text]
            self.of_job[self._hashes[text]].append(record)

    def predict(self, record: NodeRecord) -> None:
        """Add a predicted node: the node of an exact output of a job that is not
        applied. It is not in ``all``, and it takes the place of no node that exists."""
        self.by_hash[record.hash] = record
        self.by_ref.setdefault(ref_of(record), record)
        self._add(record)

    def derived_inputs(self, record: NodeRecord) -> list[str]:
        """The hash of each node that the job of the node took."""
        return provenance_inputs(record.provenance)

    def parent(self, record: NodeRecord) -> NodeRecord | None:
        if record.parent is None:
            return None
        return self.by_ref.get((record.parent.path, record.parent.id))

    def ancestors(self, record: NodeRecord) -> list[NodeRecord]:
        """The nodes above the node, the nearest first."""
        above: list[NodeRecord] = []
        seen = {ref_of(record)}
        node = self.parent(record)
        while node is not None:
            if ref_of(node) in seen:
                raise RecordsNotValid(_cycle(node))
            seen.add(ref_of(node))
            above.append(node)
            node = self.parent(node)
        return above

    def descendants(self, record: NodeRecord) -> list[NodeRecord]:
        # A predicted node can have the node reference of a node that exists, so one
        # reference can come two times: its children are read one time.
        below, todo, read, start = [], [record], set(), ref_of(record)
        while todo:
            ref = ref_of(todo.pop())
            if ref in read:
                continue
            read.add(ref)
            for child in self.children.get(ref, ()):
                if ref_of(child) == start:
                    raise RecordsNotValid(_cycle(child))
                below.append(child)
                todo.append(child)
        return below


def _cycle(record: NodeRecord) -> str:
    where = record.path if record.id is None else f"{record.path} {record.id}"
    return (
        f"the node records hold a cycle of parents at {where}: "
        "a sync of the dataset reads them again"
    )
