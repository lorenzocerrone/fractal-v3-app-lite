"""The selection: how a step finds the node of one node argument, from the node
records. See docs/selection.md.

An answer is final when no later apply can change it. An engine can wait for more
jobs than an answer needs. This engine uses these rules:

- The plan adds a predicted node for each exact output of a job that is not applied.
  So the nodes of a step are known when the step is closed, or when its task has only
  exact outputs and each of its candidates has a job or a final reason for no job.
- An answer is final when the nodes of each step that the selection names are known.
  The job of a candidate with a predicted node waits for the job of that node.
- An answer with exactly one node is not final for that reason: a job to come of a
  step with a maybe output can add a second node, and the argument is then refused (E9).
- A ``has_derived`` is final only when each step that it names is closed.
- A predicted node has no free value: its task sets them when it runs. So an answer
  of a condition that reads a free value is final only when each step that the
  selection names is closed, and the nodes of a step whose primary selection reads
  one are known only when each step that it names is closed.
"""

from dataclasses import dataclass, field

from fractal_spec.models.node.db import NodeRecord
from fractal_spec.models.selection.common import (
    AllOf,
    AnyOf,
    DatasetEntry,
    FilterRef,
    FromSelection,
    HasDerived,
    Not,
    RelatedSelection,
    ScanEntry,
    SourceEntry,
)
from fractal_spec.models.task.common import ParentOf, SameAs, SecondaryArgument, TaskDefinition
from fractal_spec.models.workflow.common import Step, Workflow

from fractal_engine.index import Records, Ref, in_order, ref_of


@dataclass
class Answer:
    """The nodes that a selection selects for one candidate."""

    nodes: list[NodeRecord]
    final: bool
    sizes: list[int] = field(default_factory=list)  # the number of nodes after each relation


def attribute(index: Records, record: NodeRecord, name: str) -> tuple[bool, object]:
    """One attribute of a node record: if it is present, and its value. A free value
    is read on the node, or on the nearest ancestor that has the key."""
    if name == "role":
        return record.fractal.role is not None, record.fractal.role
    if name in ("type", "name", "path"):
        return True, getattr(record, name)
    if name.startswith("values."):
        key = name.removeprefix("values.")
        for node in [record, *index.ancestors(record)]:
            if key in node.fractal.values:
                return True, node.fractal.values[key]
    return False, None


def conditions_of(where) -> list:
    """A ``where`` is one condition, or a list of conditions that must all hold."""
    return list(where) if isinstance(where, tuple) else [where]


class Resolver:
    """Resolves the selections of the steps of one workflow, in the order of the steps.
    ``nodes_of`` and ``closed`` hold each scan and each earlier step, by id."""

    def __init__(self, workflow: Workflow, index: Records, lists: dict[str, set[str]]):
        self.workflow, self.index = workflow, index
        self.nodes_of: dict[str, list[NodeRecord]] = {}
        self.closed: dict[str, bool] = {}
        self.known: dict[str, bool] = {}  # the nodes of the step are known, see above
        for scan in workflow.scans:
            listed = lists.get(scan.id, set())
            self.nodes_of[scan.id] = [record for record in index.all if record.hash in listed]
            self.closed[scan.id] = self.known[scan.id] = True  # a run starts no probe
        self._given: dict[int, dict[Ref, NodeRecord]] = {}

    # The entries of ``from`` -------------------------------------------------------

    def expand(self, entries) -> list:
        """The entries, with the entries of each source in the place of its name."""
        plain = []
        for entry in entries:
            if isinstance(entry, SourceEntry):
                plain += self.workflow.sources.get(entry.source, ())
            else:
                plain.append(entry)
        return plain

    def given(self, entries) -> dict[Ref, NodeRecord]:
        """The nodes that the entries give."""
        if id(entries) not in self._given:
            nodes: dict[Ref, NodeRecord] = {}
            for entry in self.expand(entries):
                if isinstance(entry, DatasetEntry):
                    root = self.index.by_ref.get((".", None))
                    if root is not None:
                        nodes[ref_of(root)] = root
                    continue
                name = entry.scan if isinstance(entry, ScanEntry) else entry.step
                for record in self.nodes_of.get(name, ()):
                    if entry.output is None or record.output == entry.output:
                        nodes[ref_of(record)] = record
            self._given[id(entries)] = nodes
        return self._given[id(entries)]

    def named(self, entries) -> set[str]:
        """The id of each scan and each step that the entries name."""
        return {
            entry.scan if isinstance(entry, ScanEntry) else entry.step
            for entry in self.expand(entries)
            if not isinstance(entry, DatasetEntry)
        }

    def named_in(self, where) -> set[str]:
        """The id of each step that a ``has_derived`` of the condition names."""
        names: set[str] = set()
        for condition in conditions_of(where):
            if isinstance(condition, FilterRef):
                names |= self.named_in(self.workflow.filters[condition.filter])
            elif isinstance(condition, AllOf):
                names |= self.named_in(condition.all)
            elif isinstance(condition, AnyOf):
                names |= self.named_in(condition.any)
            elif isinstance(condition, Not):
                names |= self.named_in(condition.not_)
            elif isinstance(condition, HasDerived):
                names |= self.named(condition.from_)
        return names

    def reads_free(self, where) -> bool:
        """True when a predicate of the condition reads a free value."""
        for condition in conditions_of(where):
            if isinstance(condition, FilterRef):
                inside = self.workflow.filters[condition.filter]
            elif isinstance(condition, AllOf):
                inside = condition.all
            elif isinstance(condition, AnyOf):
                inside = condition.any
            elif isinstance(condition, Not):
                inside = condition.not_
            elif isinstance(condition, HasDerived):
                inside = condition.where
            else:
                if condition.attribute.startswith("values."):
                    return True
                continue
            if self.reads_free(inside):
                return True
        return False

    def all_closed(self, names: set[str]) -> bool:
        return all(self.closed.get(name, False) for name in names)

    def all_known(self, names: set[str]) -> bool:
        return all(self.known.get(name, False) for name in names)

    # The condition ----------------------------------------------------------------

    def holds(self, where, record: NodeRecord) -> bool:
        return all(self._holds(condition, record) for condition in conditions_of(where))

    def _holds(self, condition, record: NodeRecord) -> bool:
        if isinstance(condition, FilterRef):
            return self.holds(self.workflow.filters[condition.filter], record)
        if isinstance(condition, AllOf):
            return all(self._holds(one, record) for one in condition.all)
        if isinstance(condition, AnyOf):
            return any(self._holds(one, record) for one in condition.any)
        if isinstance(condition, Not):
            return not self._holds(condition.not_, record)
        if isinstance(condition, HasDerived):
            given = self.given(condition.from_)
            return any(
                ref_of(node) in given and self.holds(condition.where, node)
                for node in self.index.derived.get(record.hash, ())
            )
        present, value = attribute(self.index, record, condition.attribute)
        if condition.type == "exists":
            return present
        if not present:
            return False
        wanted = condition.value
        return value in wanted if isinstance(wanted, list | tuple) else value == wanted

    # The selections ---------------------------------------------------------------

    def select(self, selection: FromSelection) -> list[NodeRecord]:
        """The nodes of a ``from`` selection: the nodes of all the entries for which
        the condition holds."""
        nodes = self.given(selection.from_).values()
        return in_order(node for node in nodes if self.holds(selection.where, node))

    def names_of(self, selection: FromSelection | RelatedSelection) -> tuple[set[str], set[str]]:
        """The ids that a selection names, and those that a ``has_derived`` names."""
        parts = [selection] if isinstance(selection, FromSelection) else selection.related
        derived: set[str] = set()
        names: set[str] = set()
        for part in parts:
            names |= self.named(part.from_)
            derived |= self.named_in(part.where)
        return names | derived, derived

    def walk(self, relation, start: list[NodeRecord]) -> list[NodeRecord]:
        """One relation maps a set of nodes to a set of nodes. A node stays when an
        entry of ``from`` gives it and the condition holds."""
        index, reached = self.index, []
        for node in start:
            if relation.type == "sibling_of":
                if node.parent is not None:
                    siblings = index.children.get((node.parent.path, node.parent.id), ())
                    reached += [one for one in siblings if ref_of(one) != ref_of(node)]
            elif relation.type == "descendant_of":
                reached += index.descendants(node)
            elif relation.type == "ancestor_of":
                reached += index.ancestors(node)
            else:  # derived_from
                reached += index.derived.get(node.hash, ())
        given = self.given(relation.from_)
        return in_order(
            node for node in reached if ref_of(node) in given and self.holds(relation.where, node)
        )

    def default(self, argument: SecondaryArgument, candidate: NodeRecord) -> list[NodeRecord]:
        """The default node of a secondary node argument: one relation in the tree."""
        default = argument.default
        if default is None:
            return []
        if isinstance(default, SameAs):
            return [candidate]
        above = self.index.ancestors(candidate)
        if isinstance(default, ParentOf):
            return above[:1]
        return [node for node in above if node.fractal.role == default.role][:1]

    def secondary(
        self, step: Step, definition: TaskDefinition, candidate: NodeRecord
    ) -> dict[str, Answer]:
        """The answer of each secondary selection of the step, for one candidate."""
        answers: dict[str, Answer] = {}

        def resolve(name: str) -> Answer:
            if name in answers:
                return answers[name]
            argument = definition.secondary[name]
            selection = step.secondary.get(name)
            if selection is None:
                # The tree of the nodes that exist does not change in a run.
                answer = Answer(self.default(argument, candidate), True)
                answer.sizes = [len(answer.nodes)]
            else:
                names, derived = self.names_of(selection)
                final = True
                if isinstance(selection, FromSelection):
                    nodes = self.select(selection)
                    sizes = [len(nodes)]
                else:
                    nodes, sizes = [candidate], []
                    if selection.anchor is not None:
                        anchor = resolve(selection.anchor)
                        nodes, final = anchor.nodes, anchor.final
                    for relation in selection.related:
                        nodes = self.walk(relation, nodes)
                        sizes.append(len(nodes))
                parts = [selection] if isinstance(selection, FromSelection) else selection.related
                free = self.reads_free(argument.accepts.where) or any(
                    self.reads_free(part.where) for part in parts
                )
                if free:
                    # A node to come can still get the free value that the answer reads.
                    final = final and self.all_closed(names)
                else:
                    final = final and self.all_closed(derived) and self.all_known(names)
                answer = Answer(nodes, final, sizes)
            answers[name] = answer
            return answer

        for name in definition.secondary:
            resolve(name)
        return answers
