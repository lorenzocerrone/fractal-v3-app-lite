"""The plan, the preview and the selection counts. See docs/run.md, docs/clear.md
and docs/selection.md.

The plan is a function on documents: the workflow, the task definitions, the
dataset record, the node records, the hash of each applied job, the list of each
scan and the id of the run. It opens no file and reads no state of a run.
"""

import json
import uuid
from dataclasses import dataclass, field

import jsonschema
from fractal_hash import job_provenance
from fractal_predictor import predict
from fractal_spec.models.changeset.common import (
    JobMark,
    JobProvenance,
    ProbeProvenance,
)
from fractal_spec.models.node.common import FractalTrait, NodeRef
from fractal_spec.models.node.db import DatasetRecord, NodeRecord
from fractal_spec.models.run.common import JobNotMade, Plan, Preview, StepState
from fractal_spec.models.selection.common import NodeCounts, RelatedSelection, SelectionCounts
from fractal_spec.models.task.common import (
    Accepts,
    Job,
    JobNode,
    KnownNode,
    KnownPrimaryNode,
    PredictRequest,
    PrimaryNode,
    TaskDefinition,
)
from fractal_spec.models.workflow.common import Step, Workflow

from fractal_engine.collector import paused
from fractal_engine.index import Records, Ref, ref_of
from fractal_engine.selection import Answer, Resolver

TaskKey = tuple[str, str, str]  # the package, the name and the version of a task
Definitions = dict[TaskKey, TaskDefinition]
GROUPS = ("deleted", "not_seen", "overwrite", "maybe_overwrite")


def task_key(task) -> TaskKey:
    return (task.package, task.name, task.version)


def known(record: NodeRecord) -> KnownNode:
    return KnownNode(
        path=record.path,
        id=record.id,
        type=record.type,
        name=record.name,
        role=record.fractal.role,
        hash=record.hash,
    )


def job_node(record: NodeRecord) -> JobNode:
    return JobNode(path=record.path, id=record.id, hash=record.hash, value=record.value)


def node_ref(ref: Ref) -> NodeRef:
    return NodeRef(path=ref[0], id=ref[1])


@dataclass
class JobReason:
    """Why the next run has a job: ``new`` when no record comes from a job of the
    task on its primary node, ``changed`` when one does and its job is not the job
    of now, ``again`` when the job is applied and a later job needs the data of a
    node of it. After a delete and a sync, a missing output is ``new`` too, and so
    are a job that failed and the jobs after it: they have no record.

    The job of a record answers for one job only: first for a job whose nodes of
    now are at the places of its nodes.

    ``nodes``: the nodes of the job before, which the run replaces (for ``again``,
    the nodes of the job itself). ``task``: the version before and now, when it
    changed. ``parameters``: each filled parameter that differs, with ``before``
    and ``now``, a side with no value has no key. ``inputs``: each node argument
    whose nodes differ (another node, another order of many nodes, or no node
    against no argument), with the steps that make its nodes of now in the run. A
    ``changed`` job with all three empty differs by what the hash holds beside
    them only: the scheme of the hash."""

    step: str
    primary: NodeRef
    kind: str
    nodes: tuple[NodeRef, ...] = ()
    task: tuple[str, str] | None = None
    parameters: list[dict] = field(default_factory=list)
    inputs: dict[str, list[str]] = field(default_factory=dict)


@dataclass
class StepJob:
    """What the next run does with one primary node of a step, as the counts of
    the step say it: ``jobs`` (it runs), ``exist`` (its job is applied), ``waiting``
    (for a job of another step), ``blocked`` or ``refused``, with the text of why."""

    primary: NodeRef
    outcome: str
    text: str | None = None


@dataclass
class StepWork:
    """What the plan finds for one step."""

    step: Step
    jobs: int = 0
    exist: int = 0
    waiting: int = 0
    blocked: int = 0
    refused: int = 0
    closed: bool = False
    can_close: bool = True
    primary_waits: bool = False
    blind: bool = False  # a candidate waits, and the plan does not know its job
    candidates: list[NodeRecord] = field(default_factory=list)
    outcome: dict[str, str] = field(default_factory=dict)  # by the hash of the primary node
    selected: dict[str, set[Ref]] = field(default_factory=dict)  # by the node argument
    counts: dict[str, list[list[int]]] = field(default_factory=dict)  # none, one, many
    final: bool = True

    def state(self) -> StepState:
        return StepState(
            step=self.step.id,
            jobs=self.jobs,
            exist=self.exist,
            waiting=self.waiting,
            blocked=self.blocked,
            refused=self.refused,
            closed=self.closed,
        )


class Analysis:
    """One reading of the workflow on the records as they are now. The plan, the
    preview and the selection counts are views of it."""

    def __init__(
        self,
        workflow: Workflow,
        definitions: Definitions,
        dataset: DatasetRecord,
        records: list[NodeRecord],
        applied: set[str],
        lists: dict[str, set[str]],
        run: uuid.UUID | None = None,
        last_probe: dict[str, set[str]] | None = None,
    ):
        self.workflow, self.definitions, self.dataset = workflow, definitions, dataset
        self.applied, self.lists = applied, lists
        self.run = run or uuid.uuid4()
        self.last_probe = last_probe or {}
        self.required: dict[str, str] = {}  # the hash of each required job, with its step
        self.made: dict[str, Job] = {}  # the job of each required hash
        self.outputs: dict[str, dict] = {}  # the predicted exact outputs of each job
        self.jobs: list[Job] = []
        self.blocked: list[JobNotMade] = []
        self.refused: list[JobNotMade] = []
        self.steps: dict[str, StepWork] = {}
        self.predicted: dict[str, NodeRecord] = {}  # by hash: nodes of jobs not applied
        self._again: set[str] = set()  # the jobs that make the data of a node again
        self._valid: dict[tuple, str | None] = {}
        # One plan asks for the same node many times: a well is above each of its
        # images. The records do not change in one reading, so each shape is made once.
        self._known: dict[int, KnownNode] = {}
        self._reasons: list[JobReason] | None = None
        self._job_node: dict[int, JobNode] = {}
        with paused():
            self.index = Records(records)
            self.resolver = Resolver(workflow, self.index, lists)
            for step in workflow.steps:
                self._step(step)
            self._make_data_again()
            self.groups = self._not_current()
            self.clears = self._clears()

    # The jobs ---------------------------------------------------------------------

    def _accepts(self, accepts: Accepts, record: NodeRecord, name: str) -> str | None:
        """The reason why a node is not what a node argument accepts, or None."""
        if record.type != accepts.type:
            return f"{name} accepts a {accepts.type}, not the {record.type} {record.path}"
        if accepts.role is not None and record.fractal.role != accepts.role:
            return f"{name} accepts the role {accepts.role}, not {record.fractal.role}"
        if not self.resolver.holds(accepts.where, record):
            return f"{record.path} is not what {name} accepts"
        return None

    def known(self, record: NodeRecord) -> KnownNode:
        if id(record) not in self._known:
            self._known[id(record)] = known(record)
        return self._known[id(record)]

    def job_node(self, record: NodeRecord) -> JobNode:
        if id(record) not in self._job_node:
            self._job_node[id(record)] = job_node(record)
        return self._job_node[id(record)]

    def _parameters(self, definition: TaskDefinition, parameters: dict) -> str | None:
        """The message of the schema when the values do not follow it, or None."""
        key = (definition.name, json.dumps(parameters, sort_keys=True))
        if key not in self._valid:
            try:
                jsonschema.validate(parameters, definition.parameters)
                self._valid[key] = None
            except jsonschema.ValidationError as error:
                self._valid[key] = f"the parameters of {definition.name}: {error.message}"
            except jsonschema.SchemaError as error:
                self._valid[key] = f"the schema of {definition.name} is not valid: {error.message}"
        return self._valid[key]

    def _step(self, step: Step) -> None:
        resolver = self.resolver
        work = self.steps[step.id] = StepWork(step)
        definition = self.definitions.get(task_key(step.task))
        names, derived = resolver.names_of(step.primary)
        # A ``has_derived`` on a step that is not closed can still change its answer.
        work.primary_waits = not resolver.all_closed(derived)
        work.candidates = resolver.select(step.primary)
        primary_name = definition.primary.name if definition else "primary"
        work.selected[primary_name] = {ref_of(node) for node in work.candidates}
        # The counts are final when each step that a selection of the step names is
        # closed: a predicted node is counted, and its job can still fail.
        every = set(names)
        for selection in step.secondary.values():
            every |= resolver.names_of(selection)[0]
        work.final = resolver.all_closed(every)
        # The closed step (docs/run.md): each step that a selection of the step
        # names is closed, the secondary selections too (E9).
        work.can_close = work.final
        for candidate in work.candidates:
            kind, text = self._candidate(work, definition, candidate)
            work.outcome[candidate.hash] = kind
            if kind == "blind":
                kind, work.blind = "waiting", True
            place = NodeRef(path=candidate.path, id=candidate.id)
            if kind == "blocked":
                self.blocked.append(JobNotMade(step=step.id, primary=place, text=text))
            elif kind == "refused":
                self.refused.append(JobNotMade(step=step.id, primary=place, text=text))
            setattr(work, kind, getattr(work, kind) + 1)
        # The nodes of the step: the nodes of the jobs that the step requires.
        resolver.nodes_of[step.id] = [
            node
            for hash_, owner in self.required.items()
            if owner == step.id
            for node in self.index.of_job.get(hash_, ())
        ]
        # The step is closed when each step that it names is closed, and each
        # candidate has an applied job or a final reason for no job.
        work.closed = work.can_close and work.waiting == 0 and work.jobs == 0
        resolver.closed[step.id] = work.closed
        # The nodes of the step are known: the predictor names each node to come.
        exact_only = (
            definition is not None
            and not definition.other_outputs
            and all(output.promise == "exact" for output in definition.outputs.values())
        )
        # A candidate to come has no free value yet. While the step can still get a
        # candidate, an answer that reads one can change: the nodes are not known.
        free = resolver.reads_free(step.primary.where) or (
            definition is not None
            and any(
                resolver.reads_free(argument.accepts.where)
                for argument in [definition.primary, *definition.secondary.values()]
            )
        )
        resolver.known[step.id] = work.closed or (
            exact_only
            and not work.blind
            and resolver.all_known(names)
            and (work.can_close or not free)
        )

    def _candidate(self, work: StepWork, definition, candidate: NodeRecord) -> tuple[str, str]:
        """The job of one candidate, or the reason for no job: ``jobs``, ``exist``,
        ``waiting``, ``blocked`` or ``refused``."""
        step = work.step
        if definition is None:
            task = step.task
            text = f"no registered task {task.package} {task.name} {task.version}"
            return "refused", f"{text} for OME-Zarr {self.dataset.ome_zarr_version}"
        for name in step.secondary.keys() - definition.secondary.keys():
            return "refused", f"{definition.name} has no node argument {name}"
        answers = self.resolver.secondary(step, definition, candidate)
        self._count(work, definition, answers)
        if work.primary_waits:
            return "blind", ""
        why = self._accepts(definition.primary.accepts, candidate, definition.primary.name)
        if why is not None:
            return "refused", why
        nodes: dict[str, NodeRecord | list[NodeRecord] | None] = {}
        for name, argument in definition.secondary.items():
            answer = answers[name]
            if not answer.final:
                return "blind", ""
            if not answer.nodes and not argument.optional:
                return "blocked", f"{name} gets no node"
            if len(answer.nodes) > 1 and not argument.many:
                return "refused", f"{name} takes one node, and gets {len(answer.nodes)}"
            for node in answer.nodes:
                why = self._accepts(argument.accepts, node, name)
                if why is not None:
                    return "refused", why
            if argument.many:
                nodes[name] = answer.nodes
            else:
                nodes[name] = answer.nodes[0] if answer.nodes else None

        # The predictor gives the filled values, the hash of the job and its nodes.
        request = PredictRequest(
            task=step.task,
            definition=definition,
            parameters=step.parameters,
            primary=KnownPrimaryNode(name=definition.primary.name, node=self.known(candidate)),
            ancestors=tuple(self.known(node) for node in self.index.ancestors(candidate)),
            secondary={
                name: None
                if node is None
                else tuple(self.known(one) for one in node)
                if isinstance(node, list)
                else self.known(node)
                for name, node in nodes.items()
            },
        )
        prediction = predict(request)
        if prediction.type == "refusal":
            return "refused", prediction.text
        why = self._parameters(definition, prediction.parameters)
        if why is not None:
            return "refused", why
        if prediction.job_hash in self.required:
            owner = self.required[prediction.job_hash]
            return "refused", f"a job of the step {owner} has the same hash"
        job = Job(
            run=self.run,
            job=uuid.uuid4(),
            hash=prediction.job_hash,
            step=step.id,
            ome_zarr_version=self.dataset.ome_zarr_version,
            dataset_folder=self.dataset.folder,
            task=step.task,
            command=definition.command,
            exact=tuple(
                name for name, output in definition.outputs.items() if output.promise == "exact"
            ),
            primary=PrimaryNode(name=definition.primary.name, node=self.job_node(candidate)),
            secondary={
                name: None
                if node is None
                else tuple(self.job_node(one) for one in node)
                if isinstance(node, list)
                else self.job_node(node)
                for name, node in nodes.items()
            },
            parameters=prediction.parameters,
        )
        self.required[job.hash] = step.id
        self.made[job.hash] = job
        self.outputs[job.hash] = dict(prediction.outputs)
        # The engine creates no job while an applied job with the same hash exists.
        if job.hash in self.applied:
            return "exist", ""
        self._predict_nodes(job, prediction.outputs)
        taken = [candidate]
        for node in nodes.values():
            taken += node if isinstance(node, list) else [node] if node is not None else []
        # A node of the job is the node of a job that is not applied: the job waits.
        if any(node.hash in self.predicted for node in taken):
            return "waiting", ""
        # A job needs the data of each node that it takes.
        no_data = [node for node in taken if node.state == "no_data"]
        if no_data:
            self._again |= {
                self.index.job_of[node.hash] for node in no_data if node.hash in self.index.job_of
            }
            return "waiting", ""
        self.jobs.append(job)
        return "jobs", ""

    def _predict_nodes(self, job: Job, outputs: dict) -> None:
        """The node of each exact output of a job that is not applied. The predictor
        gives its type, its role, its name, its path and its hash before the job
        runs, so a later step can count it, and its job waits."""
        provenance = job_provenance(
            job.task, job.parameters, job.primary.name, job.primary.node, job.secondary
        )
        for name, node in outputs.items():
            if node.hash in self.index.by_hash:
                continue
            auxiliary = node.path is None
            record = NodeRecord(
                path=node.parent.path if auxiliary else node.path,
                id=f"{name}/{node.name}" if auxiliary else None,
                type=node.type,
                name=node.name,
                parent=node.parent,
                fractal=FractalTrait(role=node.role),
                hash=node.hash,
                output=name,
                provenance=provenance,
                job_mark=JobMark(run=job.run, job=job.job),
            )
            self.predicted[record.hash] = record
            self.index.predict(record)

    def _count(self, work: StepWork, definition: TaskDefinition, answers: dict[str, Answer]):
        """Add one candidate to the selection counts of the step."""
        for name, answer in answers.items():
            work.selected.setdefault(name, set()).update(ref_of(node) for node in answer.nodes)
            counts = work.counts.setdefault(name, [[0, 0, 0] for _ in answer.sizes])
            for count, size in zip(counts, answer.sizes, strict=False):
                count[min(size, 2)] += 1

    def _make_data_again(self) -> None:
        """A job that is not applied takes a node with no data: the plan holds the
        job that created the node, with the hash of the applied job."""
        todo, seen = list(self._again), set()
        while todo:
            hash_ = todo.pop()
            job = self.made.get(hash_)
            if hash_ in seen or job is None or hash_ not in self.applied:
                continue  # the node is not current, or its job is in the plan already
            seen.add(hash_)
            taken = [job.primary.node]
            for node in job.secondary.values():
                taken += list(node) if isinstance(node, tuple) else [node] if node else []
            before = {
                self.index.job_of[node.hash]
                for node in taken
                if node.hash in self.index.job_of
                and self.index.by_hash[node.hash].state == "no_data"
            }
            work = self.steps[job.step]
            work.exist -= 1
            work.closed = self.resolver.closed[job.step] = False
            work.outcome[job.primary.node.hash] = "waiting" if before else "jobs"
            if before:
                work.waiting += 1
                todo += before
            else:
                work.jobs += 1
                self.jobs.append(job)

    # The nodes that are not current ------------------------------------------------

    def _unseen(self) -> set[str]:
        """The nodes of a scan that its last probe did not return."""
        unseen: set[str] = set()
        for scan in self.workflow.scans:
            if scan.id in self.last_probe:
                unseen |= self.lists.get(scan.id, set()) - self.last_probe[scan.id]
        return unseen

    def _not_current(self) -> dict[Ref, int]:
        """Each node that a run deletes or can delete, with its group of the preview,
        as a position in ``GROUPS``."""
        index = self.index
        by_task: dict[tuple[str, str], list[StepWork]] = {}
        for work in self.steps.values():
            by_task.setdefault((work.step.task.package, work.step.task.name), []).append(work)
        listed = set().union(*[self.lists.get(scan.id, set()) for scan in self.workflow.scans])

        # A node of a scan is current when the workflow holds the scan. The node of a
        # job is current when the workflow requires its job.
        stale = {
            record.hash
            for record in index.all
            if (isinstance(record.provenance, ProbeProvenance) and record.hash not in listed)
            or (
                isinstance(record.provenance, JobProvenance)
                and index.job_of[record.hash] not in self.required
            )
        }
        groups: dict[Ref, int] = {}
        for record in index.all:
            if record.hash not in stale:
                continue
            provenance = record.provenance
            if provenance is None or isinstance(provenance, ProbeProvenance):
                groups[ref_of(record)] = 0
            elif not stale & set(index.derived_inputs(record)):
                # The nodes that the job took are current, so the node has its own
                # reason. Every other node follows the nodes of its job, below. The
                # answer waits while a step with the task can still require the job.
                steps = by_task.get((provenance.task.package, provenance.task.name), [])
                kinds = [work.outcome.get(provenance.primary.node) for work in steps]
                # A step that does not take the primary node of the job now, and can
                # still get a candidate, can still require the job.
                can_come = any(
                    kind is None and (work.waiting or not work.can_close)
                    for work, kind in zip(steps, kinds, strict=True)
                )
                if any(kind == "blind" for kind in kinds):
                    groups[ref_of(record)] = 3
                elif any(kind in ("jobs", "waiting", "exist") for kind in kinds):
                    groups[ref_of(record)] = 2  # the job of the node runs again
                elif can_come:
                    groups[ref_of(record)] = 3  # the answer is not final
                elif any(kind is not None for kind in kinds):
                    groups[ref_of(record)] = 2  # a final reason for no job
                else:
                    groups[ref_of(record)] = 0

        # A node that comes from a node of a scan that the last probe did not return.
        unseen, from_unseen = self._unseen(), {}

        def comes_from_unseen(record: NodeRecord) -> bool:
            if record.hash not in from_unseen:
                from_unseen[record.hash] = record.hash in unseen or any(
                    comes_from_unseen(index.by_hash[used])
                    for used in index.derived_inputs(record)
                    if used in index.by_hash
                )
            return from_unseen[record.hash]

        if unseen:
            for ref, group in groups.items():
                if group == 2 and comes_from_unseen(index.by_ref[ref]):
                    groups[ref] = 1

        # The engine follows the records: each node that a job created from such a
        # node, each node inside it, and each other node of its job, until it finds
        # no more. The node is in the first group of the nodes that it follows.
        found = True
        while found:
            found = False
            by_hash = {index.by_ref[ref].hash: group for ref, group in groups.items()}
            by_job: dict[str, int] = {}
            for hash_, group in by_hash.items():
                job = index.job_of.get(hash_)
                if job is not None:
                    by_job[job] = min(group, by_job.get(job, 9))
            for record in index.all:
                if record.provenance is None:
                    continue
                causes = [by_hash[used] for used in index.derived_inputs(record) if used in by_hash]
                if record.parent is not None:
                    parent = (record.parent.path, record.parent.id)
                    causes += [groups[parent]] if parent in groups else []
                job = index.job_of.get(record.hash)
                causes += [by_job[job]] if job in by_job else []
                ref = ref_of(record)
                if causes and min(causes) < groups.get(ref, 9):
                    groups[ref] = min(causes)
                    found = True
        return groups

    # The nodes to clear ------------------------------------------------------------

    def _takers(self) -> dict[str, set[str]]:
        """For each step, the steps that can take its nodes: a selection names it,
        directly or through a source."""
        takers: dict[str, set[str]] = {}
        for step in self.workflow.steps:
            for selection in [step.primary, *step.secondary.values()]:
                parts = (
                    selection.related if isinstance(selection, RelatedSelection) else [selection]
                )
                for part in parts:
                    for name in self.resolver.named(part.from_):
                        takers.setdefault(name, set()).add(step.id)
        return takers

    def _clears(self) -> list[Ref]:
        """The nodes of a temporary step whose data no later job needs."""
        index, closed, takers = self.index, self.resolver.closed, self._takers()

        def done(step_id: str | None) -> bool:
            return step_id is None or (
                closed.get(step_id, False)
                and all(closed.get(taker, False) for taker in takers.get(step_id, ()))
            )

        clears: dict[Ref, NodeRecord] = {}
        for work in self.steps.values():
            if not work.step.temporary or not done(work.step.id):
                continue
            # With a node: each node inside it, and each other node of its job.
            group: dict[Ref, NodeRecord] = {}
            todo = list(self.resolver.nodes_of[work.step.id])
            while todo:
                node = todo.pop()
                if ref_of(node) in group or ref_of(node) in self.groups:
                    continue
                if node.hash in self.predicted:
                    continue
                group[ref_of(node)] = node
                todo += index.descendants(node)
                todo += index.of_job.get(index.job_of.get(node.hash, ""), ())
            owners = {self.required.get(index.job_of.get(node.hash, "")) for node in group.values()}
            if all(done(owner) for owner in owners):
                clears |= group
        return [
            ref
            for ref, node in sorted(clears.items(), key=lambda item: (item[0][0], item[0][1] or ""))
            if node.state == "data" and node.type != "auxiliary"
        ]

    # The views --------------------------------------------------------------------

    def _refs(self, *groups: int) -> tuple[NodeRef, ...]:
        refs = [ref for ref, group in self.groups.items() if group in groups]
        return tuple(node_ref(ref) for ref in sorted(refs, key=lambda ref: (ref[0], ref[1] or "")))

    def plan(self) -> Plan:
        return Plan(
            deletes=self._refs(0, 1, 2),
            clears=tuple(node_ref(ref) for ref in self.clears),
            jobs=tuple(self.jobs),
            blocked=tuple(self.blocked),
            refused=tuple(self.refused),
            steps=tuple(work.state() for work in self.steps.values()),
        )

    def preview(self) -> Preview:
        return Preview(
            steps=tuple(work.state() for work in self.steps.values()),
            blocked=tuple(self.blocked),
            refused=tuple(self.refused),
            deleted=self._refs(0),
            not_seen=self._refs(1),
            overwrite=self._refs(2),
            maybe_overwrite=self._refs(3),
        )

    def selection_counts(self) -> list[SelectionCounts]:
        return [
            SelectionCounts(
                step=work.step.id,
                primary=len(work.candidates),
                final=work.final,
                secondary={
                    name: tuple(
                        NodeCounts(none=none, one=one, many=many) for none, one, many in counts
                    )
                    for name, counts in work.counts.items()
                },
            )
            for work in self.steps.values()
        ]

    def owners(self) -> dict[Ref, str]:
        """The step or the scan that each node belongs to. No record stores it: the
        engine computes it from the workflow."""
        owners: dict[Ref, str] = {}
        for scan in self.workflow.scans:
            for node in self.resolver.nodes_of[scan.id]:
                owners[ref_of(node)] = scan.id
        for record in self.index.all:
            owner = self.required.get(self.index.job_of.get(record.hash, ""))
            if owner is not None:
                owners[ref_of(record)] = owner
        return owners

    def jobs_of(self, step: str) -> list[StepJob]:
        """What the next run does with each primary node of one step, in the order
        of its candidates: see ``StepJob``. A step that the workflow does not have
        has none."""
        work = self.steps.get(step)
        if work is None:
            return []
        texts = {
            (one.primary.path, one.primary.id): one.text
            for one in [*self.blocked, *self.refused]
            if one.step == step
        }
        found = []
        for candidate in work.candidates:
            outcome = work.outcome[candidate.hash]
            primary = NodeRef(path=candidate.path, id=candidate.id)
            text = texts.get(ref_of(candidate)) if outcome in ("blocked", "refused") else None
            # A blind candidate waits, as the counts of the step say.
            found.append(StepJob(primary, "waiting" if outcome == "blind" else outcome, text))
        return found

    # The reasons ------------------------------------------------------------------

    def reasons(self) -> list[JobReason]:
        """The reason of each job that the next run has, or that waits for another
        job: see ``JobReason``. The plan decides by the hash of a job; this compares
        the job with the record of a job of the same task and primary node that the
        workflow no longer requires. One reading computes them one time."""
        if self._reasons is not None:
            return self._reasons
        index = self.index
        stale: dict[tuple, list[str]] = {}  # by the task and the primary node
        for record in index.all:
            job = index.job_of.get(record.hash)
            provenance = record.provenance
            if job is None or job in self.required or not isinstance(provenance, JobProvenance):
                continue
            key = (provenance.task.package, provenance.task.name, provenance.primary.path)
            key += (provenance.primary.id,)
            if job not in stale.setdefault(key, []):
                stale[key].append(job)
        todo, pairs = [], []
        for job in self.made.values():
            if self.steps[job.step].outcome.get(job.primary.node.hash) not in ("jobs", "waiting"):
                continue
            todo.append(job)
            if job.hash in self.applied:
                continue
            key = (job.task.package, job.task.name, job.primary.node.path, job.primary.node.id)
            pairs += [
                (*self._against(job, before), job.hash, before) for before in stale.get(key, ())
            ]
        # A job of before answers for one job: the nearest pairs first, and in the
        # order of the workflow when two are as near.
        given: dict[str, JobReason] = {}
        used: set[str] = set()
        for _, reason, job, before in sorted(pairs, key=lambda pair: pair[0]):
            if job in given or before in used:
                continue
            given[job] = reason
            used.add(before)
        self._reasons = []
        for job in todo:
            primary = NodeRef(path=job.primary.node.path, id=job.primary.node.id)
            if job.hash in self.applied:
                nodes = tuple(node_ref(ref_of(one)) for one in index.of_job[job.hash])
                self._reasons.append(JobReason(job.step, primary, "again", nodes))
            else:
                self._reasons.append(given.get(job.hash) or JobReason(job.step, primary, "new"))
        return self._reasons

    def _against(self, job: Job, before: str) -> tuple[tuple[int, int], JobReason]:
        """The reason of a job against the job of a record that is not current, and
        how far the two are: a job of before whose nodes are at the places of the
        nodes of now comes first (two steps can have one task), then the one with
        the fewest differences."""
        records = self.index.of_job[before]
        provenance = records[0].provenance
        assert isinstance(provenance, JobProvenance)  # a record of a job
        reason = JobReason(
            job.step,
            NodeRef(path=job.primary.node.path, id=job.primary.node.id),
            "changed",
            tuple(node_ref(ref_of(one)) for one in records),
        )
        if provenance.task.version != job.task.version:
            reason.task = (provenance.task.version, job.task.version)
        then, now = provenance.parameters, job.parameters
        for name in sorted(then.keys() | now.keys()):
            # As the hash reads them: true is not 1.
            if name not in then or name not in now or _text(then[name]) != _text(now[name]):
                values = {"before": then[name]} if name in then else {}
                values |= {"now": now[name]} if name in now else {}
                reason.parameters.append({"name": name} | values)

        # The hashes of the nodes of each node argument, before and now, in their
        # order: one hash, a tuple of hashes, None, or no key for no argument. A node
        # of the provenance has its hash in ``node``, a node of a job in ``hash``.
        inputs = {job.primary.name: provenance.primary.node}
        inputs |= {name: _hashes(bound, "node") for name, bound in provenance.secondary.items()}
        given = {job.primary.name: job.primary.node.hash}
        given |= {name: _hashes(bound, "hash") for name, bound in job.secondary.items()}
        for name in sorted(inputs.keys() | given.keys()):
            if name in inputs and name in given and inputs[name] == given[name]:
                continue
            # The step whose job of the next run makes a node of now: the input is
            # made again. With none, the step takes another node that exists.
            made = {
                self.required[self.index.job_of[one]]
                for one in _bound(given.get(name))
                if one in self.predicted
            }
            reason.inputs[name] = [step for step in self.steps if step in made]
        places = {
            (node.parent.path, f"{name}/{node.name}") if node.path is None else (node.path, None)
            for name, node in self.outputs[job.hash].items()
        }
        near = sum(ref_of(one) in places for one in records)
        far = len(reason.parameters) + len(reason.inputs) + (reason.task is not None)
        return (-near, far), reason


def _bound(bound) -> tuple:
    """The nodes of a node argument: one node, a tuple of nodes or None."""
    return bound if isinstance(bound, tuple) else () if bound is None else (bound,)


def _hashes(bound, name: str):
    """The hash of each node of a node argument, as the argument holds them."""
    if isinstance(bound, tuple):
        return tuple(getattr(one, name) for one in bound)
    return None if bound is None else getattr(bound, name)


def _text(value) -> str:
    return json.dumps(value, sort_keys=True)


def make_plan(workflow, definitions, dataset, records, applied, lists, run) -> Plan:
    """The plan, from the records as they are now."""
    return Analysis(workflow, definitions, dataset, records, applied, lists, run).plan()


def make_preview(workflow, definitions, dataset, records, applied, lists, last_probe=None):
    """The preview: the state of each step, and the nodes that a run deletes or can
    delete. The preview needs no run and changes nothing."""
    analysis = Analysis(
        workflow, definitions, dataset, records, applied, lists, last_probe=last_probe
    )
    return analysis.preview()


def selection_counts(workflow, definitions, dataset, records, applied, lists):
    """The selection counts of each step."""
    return Analysis(workflow, definitions, dataset, records, applied, lists).selection_counts()


def delete_cascade(records: list[NodeRecord], nodes: list[NodeRef]) -> list[NodeRef]:
    """The nodes to delete when a user names ``nodes``: these nodes, each node that a
    job created from them, each node inside them, and each other node of their jobs.
    A name that no record has stays in the list: a missing node or unlisted data."""
    index = Records(records)
    marked: dict[Ref, NodeRecord | None] = {}
    todo = []
    for node in nodes:
        record = index.by_ref.get((node.path, node.id))
        marked[(node.path, node.id)] = record
        todo += [record] if record is not None else []
    while todo:
        record = todo.pop()
        more = index.derived.get(record.hash, []) + index.descendants(record)
        more += index.of_job.get(index.job_of.get(record.hash, ""), [])
        for one in more:
            if ref_of(one) not in marked:
                marked[ref_of(one)] = one
                todo.append(one)
    return [node_ref(ref) for ref in sorted(marked, key=lambda ref: (ref[0], ref[1] or ""))]
