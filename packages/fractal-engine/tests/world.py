"""A world of records only, for the tests of the engine: the dataset ``screen`` of the
specification, in OME-Zarr 0.5, with no disk. ``World.run`` takes the part of the
loop, of the harness and of the system tasks."""

import re
import uuid

from fractal_engine import Analysis
from fractal_hash import DATASET_HASH, node_hash, provenance_hash, scan_node_hash
from fractal_spec.models.changeset.common import JobMark, JobProvenance, PrimaryHash
from fractal_spec.models.node.db import DatasetRecord, NodeRecord
from fractal_spec.models.task.common import TaskDefinition
from fractal_spec.models.workflow.common import Workflow

ROWS, COLUMNS, FIELDS = "ABCDEFGH", range(1, 13), 4


def task(name):
    return {"package": "example-tasks", "name": name, "version": "1.0.0"}


def definition(name, primary, outputs, secondary=None, required=(), other_outputs=False):
    return TaskDefinition.model_validate(
        {
            "name": name,
            "command": name,
            "ome_zarr_version": "0.5",
            "primary": primary,
            "secondary": secondary or {},
            "outputs": outputs,
            "other_outputs": other_outputs,
            "parameters": {
                "type": "object",
                "required": list(required),
                "properties": {name: {"type": "string"} for name in required},
            },
        }
    )


def exact(type, inside, name, path):
    return {
        "promise": "exact",
        "type": type,
        "role": type,
        "in": inside,
        "name": name,
        "path": path,
    }


def maybe(type, role, inside):
    return {"promise": "maybe", "type": type, "role": role, "in": inside}


IMAGE = {"name": "image", "accepts": {"type": "image", "role": "image"}, "writable": True}
WELL = {"name": "well", "accepts": {"type": "well"}, "writable": True}
DEFINITIONS = {
    ("example-tasks", one.name, "1.0.0"): one
    for one in [
        definition(
            "convert_compute",
            {"name": "unit", "accepts": {"type": "auxiliary", "role": "unit"}},
            {"image": exact("image", "well", "{unit.name}", "{unit.name}")},
            {
                "well": {
                    "accepts": {"type": "well"},
                    "writable": True,
                    "default": {"parent_of": "unit"},
                }
            },
        ),
        definition(
            "segment",
            IMAGE,
            {"label": exact("label", "image", "{label_name}", "labels/{label_name}")},
            required=["label_name"],
        ),
        definition(
            "measure",
            IMAGE,
            {"table": exact("table", "image", "{table_name}", "tables/{table_name}")},
            {"label": {"accepts": {"type": "label"}}},
            required=["table_name"],
        ),
        definition(
            "measure_optional",
            IMAGE,
            {"table": exact("table", "image", "{table_name}", "tables/{table_name}")},
            {"label": {"accepts": {"type": "label"}, "optional": True}},
            required=["table_name"],
        ),
        definition(
            "check",
            IMAGE,
            {"verdict": exact("table", "image", "{table_name}", "tables/{table_name}")},
            required=["table_name"],
        ),
        definition(
            "well_labels",
            {"name": "well", "accepts": {"type": "well"}, "writable": True},
            {"table": exact("table", "well", "{table_name}", "tables/{table_name}")},
            {"labels": {"accepts": {"type": "label"}, "many": True, "optional": True}},
            required=["table_name"],
        ),
        definition(
            "well_table",
            {"name": "well", "accepts": {"type": "well"}, "writable": True},
            {"table": exact("table", "well", "{table_name}", "tables/{table_name}")},
            {"tables": {"accepts": {"type": "table"}, "many": True}},
            required=["table_name"],
        ),
        # The tasks below are for the relations, the anchor and the answers that are
        # not final (docs/selection.md).
        definition(
            "in_well",
            IMAGE,
            {"table": exact("table", "image", "{table_name}", "tables/{table_name}")},
            {"well": {"accepts": {"type": "well"}}},
            required=["table_name"],
        ),
        definition(
            "compare",
            IMAGE,
            {"table": exact("table", "image", "{table_name}", "tables/{table_name}")},
            {"reference": {"accepts": {"type": "table"}}},
            required=["table_name"],
        ),
        definition(
            "both",
            IMAGE,
            {"table": exact("table", "image", "{table_name}", "tables/{table_name}")},
            {"label": {"accepts": {"type": "label"}}, "table": {"accepts": {"type": "table"}}},
            required=["table_name"],
        ),
        definition("find", IMAGE, {"spot": maybe("table", "spot", "image")}),
        definition(
            "use",
            WELL,
            {"table": exact("table", "well", "{table_name}", "tables/{table_name}")},
            {"spot": {"accepts": {"type": "table", "role": "spot"}}},
            required=["table_name"],
        ),
        definition(
            "segment_other",
            IMAGE,
            {"label": exact("label", "image", "{label_name}", "labels/{label_name}")},
            required=["label_name"],
            other_outputs=True,
        ),
    ]
}
SCAN = {
    "id": "convert_init",
    "task": task("convert_init"),
    "parameters": {"raw_path": "/raw/scan1", "plate_name": "plate"},
}
IMAGES = {"from": [{"step": "convert", "output": "image"}]}


def workflow(threshold=0.5, segment_where=None, temporary=False, extra=()):
    segment = {"from": IMAGES["from"]} | ({"where": segment_where} if segment_where else {})
    steps = [
        {
            "id": "convert",
            "name": "Convert",
            "task": task("convert_compute"),
            "parameters": {},
            "primary": {"from": [{"scan": "convert_init", "output": "unit"}]},
        },
        {
            "id": "segment",
            "name": "Segment",
            "task": task("segment"),
            "parameters": {"label_name": "nuclei", "threshold": threshold},
            "primary": segment,
        },
        {
            "id": "measure",
            "name": "Measure",
            "task": task("measure"),
            "temporary": temporary,
            "parameters": {"table_name": "nuclei"},
            "primary": IMAGES,
            "secondary": {
                "label": {
                    "related": [
                        {"type": "derived_from", "from": [{"step": "segment", "output": "label"}]}
                    ]
                }
            },
        },
        {
            "id": "well_table",
            "name": "Well table",
            "task": task("well_table"),
            "parameters": {"table_name": "well"},
            "primary": {"from": [{"scan": "convert_init", "output": "well"}]},
            "secondary": {
                "tables": {
                    "related": [
                        {"type": "descendant_of", "from": [{"step": "measure", "output": "table"}]}
                    ]
                }
            },
        },
        *extra,
    ]
    return Workflow.model_validate({"scans": [SCAN], "steps": steps})


class World:
    def __init__(self, rows=ROWS, columns=COLUMNS, fields=FIELDS):
        self.dataset = DatasetRecord(name="screen", folder="/data/screen", ome_zarr_version="0.5")
        self.records: dict[tuple, NodeRecord] = {}
        self.applied: set[str] = set()
        self.lists: dict[str, set[str]] = {"convert_init": set()}
        self.started: list = []
        self.nodes_of_job: dict[str, set[str]] = {}
        self.probe_nodes: list[str] = []
        # The free values that a task sets on a new node when it runs.
        self.values = lambda job, output: {}
        # The names of the nodes that a task creates for a maybe output when it runs.
        self.maybe = lambda job, output: []
        self._add(path=".", type="collection", name="screen", hash=DATASET_HASH)
        probe = {
            "scheme": 1,
            "scan": "convert_init",
            "task": task("convert_init"),
            "parameters": SCAN["parameters"],
        }

        def scanned(type, name, path, parent, output, id=None, value=None, values=None):
            hash_ = scan_node_hash(type, type if id is None else "unit", name, path, value)
            self._add(
                path=path,
                id=id,
                type=type,
                name=name,
                parent={"path": parent},
                fractal={"role": type if id is None else "unit", "values": values or {}},
                hash=hash_,
                output=output,
                value=value,
                provenance=probe,
                job_mark={"run": uuid.uuid4(), "job": uuid.uuid4()},
            )
            self.lists["convert_init"].add(hash_)
            self.probe_nodes.append(hash_)
            self.probe = probe

        scanned("plate", "plate", "plate.zarr", ".", "plate")
        for row in rows:
            for column in columns:
                well = f"plate.zarr/{row}/{column}"
                scanned(
                    "well",
                    f"{row}/{column}",
                    well,
                    "plate.zarr",
                    "well",
                    values={"row": row, "column": str(column)},
                )
                for unit in range(fields):
                    scanned(
                        "auxiliary",
                        str(unit),
                        well,
                        well,
                        "unit",
                        id=f"unit/{unit}",
                        value={"files": f"/raw/{row}{column}_f{unit}"},
                    )

    def _add(self, **fields):
        record = NodeRecord.model_validate(fields)
        self.records[(record.path, record.id)] = record

    def analysis(self, workflow, run=None, last_probe=None):
        return Analysis(
            workflow,
            DEFINITIONS,
            self.dataset,
            list(self.records.values()),
            self.applied,
            self.lists,
            run,
            last_probe,
        )

    def _delete(self, refs):
        gone = set()
        for ref in refs:
            gone.add(self.records.pop((ref.path, ref.id)).hash)
        self.applied = {hash_ for hash_ in self.applied if not self.nodes_of_job[hash_] & gone}

    def _apply(self, job):
        """The part of the harness and of the apply, for the four tasks."""
        definition = DEFINITIONS[(job.task.package, job.task.name, job.task.version)]
        nodes = {job.primary.name: job.primary.node} | {
            name: node for name, node in job.secondary.items() if hasattr(node, "path")
        }
        hashes = {
            name: None
            if node is None
            else tuple(one.hash for one in node)
            if isinstance(node, tuple)
            else node.hash
            for name, node in job.secondary.items()
        }
        provenance = JobProvenance(
            scheme=1,
            task=job.task,
            parameters=job.parameters,
            secondary=hashes,
            primary=PrimaryHash(name=job.primary.name, node=job.primary.node.hash),
        )
        assert provenance_hash(provenance) == job.hash
        values = {name: str(value) for name, value in job.parameters.items()}
        values["unit.name"] = (job.primary.node.id or "/").split("/")[1]
        made = set()
        for name, output in definition.outputs.items():
            inside = nodes[output.in_]
            if output.promise == "exact":
                new = [(_fill(output.name, values), _fill(output.path, values), None)]
            else:
                # A node of a maybe output has a path key: its path (docs/node.md).
                new = [
                    (one, f"tables/{one}", f"{inside.path}/tables/{one}")
                    for one in self.maybe(job, name)
                ]
            for node_name, relative, key in new:
                hash_ = node_hash(job.hash, name, key)
                self._add(
                    path=f"{inside.path}/{relative}",
                    type=output.type,
                    name=node_name,
                    parent={"path": inside.path},
                    fractal={"role": output.role, "values": self.values(job, name)},
                    hash=hash_,
                    output=name,
                    key=key,
                    provenance=provenance,
                    job_mark=JobMark(run=job.run, job=job.job),
                )
                made.add(hash_)
        self.nodes_of_job[job.hash] = made
        self.applied.add(job.hash)
        return provenance, made

    def run(self, workflow, fails=lambda job: False):
        """One run: plans until a plan holds nothing that the loop can start. Returns
        each plan. A delete or a clear starts alone, and the jobs come from the plan
        that follows. The loop starts a job with one hash only one time in a run."""
        run, plans, started = uuid.uuid4(), [], set()
        while True:
            plan = self.analysis(workflow, run).plan()
            plans.append(plan)
            if plan.deletes:
                self._delete(plan.deletes)
                continue
            if plan.clears:
                for ref in plan.clears:
                    record = self.records[(ref.path, ref.id)]
                    self.records[(ref.path, ref.id)] = record.model_copy(
                        update={"state": "no_data"}
                    )
                continue
            jobs = [job for job in plan.jobs if job.hash not in started]
            if not jobs:
                return plans
            for job in jobs:
                started.add(job.hash)
                self.started.append(job)
                if not fails(job):
                    self._apply(job)

    def count(self, type):
        return sum(record.type == type for record in self.records.values())


def _fill(template, values):
    return re.sub(r"\{([^}]+)\}", lambda match: values[match.group(1)], template)
