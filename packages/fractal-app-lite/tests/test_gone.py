"""``gone`` of the preview: each node that the next run deletes and that no step of
the workflow can create again (docs/demo-plan.md, "The preview says what a run
deletes").

The disk is the ``World`` of the tests of the engine: records only, and its ``run``
takes the part of the loop, of the harness and of the system tasks. The runner of
the application reads it with a sync, and starts no process. Each test asks the
preview first, and then runs the workflow in the world: ``gone`` names the nodes
that are not there after the run, and no other node."""

import importlib.util
import uuid
from datetime import UTC, datetime
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from fractal_app_lite.api import create_app
from fractal_app_lite.application import Application
from fractal_hash import provenance_hash
from fractal_spec.models.changeset.common import ProbeProvenance
from fractal_spec.models.ledger.common import JobLine
from fractal_spec.models.run.common import RunRequest
from fractal_spec.models.run.db import JobRecord, RunRecord
from fractal_spec.models.sync.common import ScanList, SyncResult


def _world():
    """The world of records of the tests of the engine, read from its file: the two
    packages share no test module."""
    file = Path(__file__).resolve().parents[2] / "fractal-engine" / "tests" / "world.py"
    spec = importlib.util.spec_from_file_location("engine_world", file)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


world = _world()
# A task of this test, beside the ones of the world: it counts the spots of one table
# of ``find``, in a table of the image. Its primary node is of a ``maybe`` output, so
# no one predicts its candidates.
world.DEFINITIONS[("example-tasks", "count", "1.0.0")] = world.definition(
    "count",
    {"name": "spot", "accepts": {"type": "table", "role": "spot"}},
    {"table": world.exact("table", "image", "{table_name}", "tables/{table_name}")},
    {"image": {"accepts": {"type": "image"}, "writable": True, "default": {"parent_of": "spot"}}},
    required=["table_name"],
)
# The converter of a real plate can create nodes that it does not declare: the same
# task as ``convert_compute``, with other outputs.
world.DEFINITIONS[("example-tasks", "convert_other", "1.0.0")] = world.DEFINITIONS[
    ("example-tasks", "convert_compute", "1.0.0")
].model_copy(update={"name": "convert_other", "other_outputs": True})
NAME = "screen"
IMAGE = "plate.zarr/A/1/0"
ONE_IMAGE = {"type": "equals", "attribute": "path", "value": IMAGE}


class Runner:
    """A sync reads the world: its records, a job line for each applied job, and the
    list of its scan. It is also the desktop of the application."""

    def __init__(self, disk):
        self.disk = disk

    def folders(self, path=None, hidden=False) -> dict:
        return {"exists": True, "folder": True, "dataset": False, "entries": 0, "error": None}

    def refuses(self, command, task=None) -> None:
        return None

    def system_task(self, dataset, name, document) -> str:
        disk = self.disk
        by_hash = {record.hash: record for record in disk.records.values()}
        lines = []
        for hash_ in disk.applied:
            nodes = sorted(disk.nodes_of_job[hash_])
            lines.append(
                JobLine(
                    line="job",
                    hash=hash_,
                    job_mark=by_hash[nodes[0]].job_mark,
                    provenance=by_hash[nodes[0]].provenance,
                    nodes=nodes,
                )
            )
        probe = ProbeProvenance.model_validate(disk.probe)
        line = JobLine(
            line="job",
            hash=provenance_hash(probe),
            job_mark={"run": uuid.uuid4(), "job": uuid.uuid4()},
            provenance=probe,
            nodes=disk.probe_nodes,
        )
        scan = ScanList(scan="convert_init", probe=line, nodes=disk.probe_nodes)
        return SyncResult(
            records=list(by_hash.values()), jobs=lines, scans=[scan], missing=[], unlisted=[]
        ).model_dump_json()


@pytest.fixture
def disk():
    return world.World(rows="AB", columns=[1, 2], fields=2)


@pytest.fixture
def app(tmp_path, disk):
    runner = Runner(disk)
    app = Application(tmp_path / "home", runner, desktop=runner)
    tasks = [one.model_dump(mode="json", by_alias=True) for one in world.DEFINITIONS.values()]
    app.register_manifest({"package": "example-tasks", "version": "1.0.0", "tasks": tasks})
    app.register_dataset(NAME, disk.dataset.folder)
    return app


@pytest.fixture
def client(app):
    api = create_app(app)
    headers = {"X-Fractal-Token": api.state.token}
    with TestClient(api, base_url="http://127.0.0.1:8765", headers=headers) as client:
        yield client


def document(flow, **change) -> dict:
    """A workflow as a document, with a change of some steps: ``{id: {key: value}}``."""
    flow = flow.model_dump(mode="json", by_alias=True)
    for step in flow["steps"]:
        step |= change.get(step["id"], {})
    return flow


def preview(client, app, draft) -> dict:
    """What the page reads for a draft, on the records of the world as they are now."""
    app.sync(NAME)
    body = {"workflow": draft, "new": True}
    answer = client.post(f"/api/datasets/{NAME}/preview", json=body).json()
    assert "error" not in answer
    return answer


def paths(refs) -> list[str]:
    return sorted(one["path"] for one in refs)


def run(disk, draft) -> set[str]:
    """Run the draft in the world. The paths of the nodes after the run."""
    disk.run(world.Workflow.model_validate(draft))
    return {path for path, _ in disk.records}


def trial(name: str, threshold: float) -> dict:
    """A trial of the segmentation: the same task with its own label, on one image."""
    return {
        "id": f"trial_{name}",
        "name": f"Trial {name}",
        "task": world.task("segment"),
        "parameters": {"label_name": f"trial_{name}", "threshold": threshold},
        "primary": {"from": world.IMAGES["from"], "where": ONE_IMAGE},
    }


def find(name: str = "find", **parameters) -> dict:
    """A step whose task promises its output as ``maybe``: no one predicts its nodes."""
    return {
        "id": name,
        "name": name.title(),
        "task": world.task("find"),
        "parameters": parameters,
        "primary": world.IMAGES,
    }


def test_the_nodes_of_a_trial_step_that_leaves_the_workflow_are_gone(client, app, disk):
    """The story of the demo: two trials of the segmentation on one image, and then
    the workflow from before them with the threshold that the person chose."""
    trials = [trial("a", 0.3), trial("b", 0.7)]
    labels = [f"{IMAGE}/labels/trial_a", f"{IMAGE}/labels/trial_b"]
    run(disk, document(world.workflow()))
    before = len(disk.started)
    with_trials = document(world.workflow(extra=trials))
    assert set(labels) <= run(disk, with_trials)
    # Two jobs: Measure and Well table name the segmentation by its id.
    assert [job.step for job in disk.started[before:]] == ["trial_a", "trial_b"]
    found = preview(client, app, with_trials)
    assert found["gone"] == [] and found["preview"]["overwrite"] == []

    # The trials leave. The segmentation has their task and takes their image, so
    # the preview says "overwrite": the run deletes the two labels, and no job
    # creates them again.
    found = preview(client, app, document(world.workflow()))
    assert paths(found["preview"]["overwrite"]) == labels
    assert found["preview"]["deleted"] == [] and found["new"] == []
    assert paths(found["gone"]) == labels

    # With the threshold of a trial: the labels of the plate and what comes from
    # them are created again, and the two labels of the trials are not.
    chosen = document(world.workflow(threshold=0.3))
    found = preview(client, app, chosen)
    assert len(found["preview"]["overwrite"]) == 8 + 8 + 4 + 2
    assert paths(found["gone"]) == labels
    assert len(found["new"]) == 8 + 8 + 4 and not set(labels) & set(paths(found["new"]))
    again = set(paths(found["preview"]["overwrite"])) - set(labels)
    after = run(disk, chosen)
    assert again <= after and not set(labels) & after
    found = preview(client, app, chosen)
    assert found["gone"] == [] and found["preview"]["overwrite"] == []


def test_a_node_that_a_job_creates_again_is_not_gone(client, app, disk):
    run(disk, document(world.workflow()))
    # A new threshold: each node that the run deletes has a job that names its place.
    draft = document(world.workflow(threshold=0.3))
    found = preview(client, app, draft)
    assert len(found["preview"]["overwrite"]) == 8 + 8 + 4 and found["gone"] == []
    assert set(paths(found["preview"]["overwrite"])) <= run(disk, draft)

    # With no last step too: no step creates the tables of the wells again.
    draft = document(world.workflow(threshold=0.7))
    del draft["steps"][3]
    found = preview(client, app, draft)
    wells = [f"plate.zarr/{well}/tables/well" for well in ("A/1", "A/2", "B/1", "B/2")]
    assert paths(found["gone"]) == wells and found["preview"]["deleted"] == []
    assert not set(wells) & run(disk, draft)


def test_a_step_that_writes_at_a_new_place_leaves_its_old_nodes(client, app, disk):
    """The step stays, and its label has a new name: the old labels are "overwrite"
    in the preview, and the jobs of the step write beside them."""
    run(disk, document(world.workflow()))
    parameters = {"label_name": "cells", "threshold": 0.5}
    draft = document(world.workflow(), segment={"parameters": parameters})
    found = preview(client, app, draft)
    old = sorted(path for path, _ in disk.records if path.endswith("labels/nuclei"))
    assert len(old) == 8 and len(found["preview"]["overwrite"]) == 8 + 8 + 4
    assert paths(found["gone"]) == old
    after = run(disk, draft)
    assert not set(old) & after and f"{IMAGE}/labels/cells" in after
    # The tables of Measure and of the wells are at their place again.
    assert set(paths(found["preview"]["overwrite"])) - set(old) <= after


def test_a_step_with_no_job_creates_nothing_again(client, app, disk):
    """Measure gets no label: its jobs are blocked, and so are the ones of the wells.
    The preview has their tables as "overwrite", since the steps take the same
    nodes; the run deletes them."""
    run(disk, document(world.workflow()))
    draft = document(world.workflow())
    relation = draft["steps"][2]["secondary"]["label"]["related"][0]
    relation["where"] = {"type": "equals", "attribute": "name", "value": "nothing"}
    found = preview(client, app, draft)
    steps = {step["step"]: step for step in found["preview"]["steps"]}
    assert steps["measure"]["blocked"] == 8 and steps["well_table"]["blocked"] == 4
    tables = paths(found["preview"]["overwrite"])
    assert len(tables) == 8 + 4 and paths(found["gone"]) == tables
    assert not set(tables) & run(disk, draft)


def test_a_node_that_no_one_predicts_can_come_again(client, app, disk):
    """The output of ``find`` is a ``maybe``: its task says which nodes when it
    runs. A step with a job to run can create its nodes again; a step whose job is
    applied creates no node of another step."""
    disk.maybe = lambda job, output: [f"spots_{job.step}"]
    both = document(world.workflow(extra=[find("find", sigma=1), find("other", sigma=2)]))
    run(disk, both)
    spots = sorted(path for path, _ in disk.records if path.endswith("tables/spots_find"))
    others = sorted(path for path, _ in disk.records if path.endswith("tables/spots_other"))
    assert len(spots) == len(others) == 8

    # A new parameter: the jobs of the step run again, and can write the same nodes.
    draft = document(world.workflow(extra=[find("find", sigma=3), find("other", sigma=2)]))
    found = preview(client, app, draft)
    assert paths(found["preview"]["overwrite"]) == spots and found["gone"] == []
    assert [one["step"] for one in found["unpredicted"]] == ["find"]
    assert set(spots) <= run(disk, draft)

    # One of the two steps leaves: the other one has its task, and its jobs are
    # applied. They do not run, and the nodes of the step that left do not come back.
    draft = document(world.workflow(extra=[find("find", sigma=3)]))
    found = preview(client, app, draft)
    assert paths(found["preview"]["overwrite"]) == others
    assert paths(found["gone"]) == others
    after = run(disk, draft)
    assert not set(others) & after and set(spots) <= after


def test_the_nodes_of_a_trial_are_gone_when_an_earlier_step_runs_again(client, app, disk):
    """The trials leave, and Convert has a new parameter in the same draft: each image
    is created again, with what comes from it. The segmentation waits for the images,
    and the plan names each node that it creates then: the labels of the trials are
    none of them."""
    labels = [f"{IMAGE}/labels/trial_a", f"{IMAGE}/labels/trial_b"]
    run(disk, document(world.workflow(extra=[trial("a", 0.3), trial("b", 0.7)])))
    draft = document(world.workflow(), convert={"parameters": {"compression": "zstd"}})
    found = preview(client, app, draft)
    steps = {step["step"]: step for step in found["preview"]["steps"]}
    assert steps["convert"]["jobs"] == 8 and steps["segment"]["waiting"] == 8
    assert len(found["preview"]["overwrite"]) == 8 + 8 + 8 + 4 + 2
    assert paths(found["gone"]) == labels
    after = run(disk, draft)
    assert set(paths(found["preview"]["overwrite"])) - set(labels) <= after
    assert not set(labels) & after


def test_a_step_on_nodes_that_no_one_predicts_can_create_its_nodes_again(client, app, disk):
    """``count`` takes the tables of ``find``, a ``maybe`` output. When ``find`` runs
    again, the plan knows no candidate of ``count``: its jobs come when the tables are
    there, and write at the same places."""
    disk.maybe = lambda job, output: ["spots"]
    count = {
        "id": "count",
        "name": "Count",
        "task": world.task("count"),
        "parameters": {"table_name": "count"},
        "primary": {"from": [{"step": "find", "output": "spot"}]},
    }
    run(disk, document(world.workflow(extra=[find(sigma=1), count])))
    counts = sorted(path for path, _ in disk.records if path.endswith("tables/count"))
    assert len(counts) == 8
    draft = document(world.workflow(extra=[find(sigma=2), count]))
    found = preview(client, app, draft)
    steps = {step["step"]: step for step in found["preview"]["steps"]}
    assert steps["find"]["jobs"] == 8 and steps["count"]["jobs"] + steps["count"]["waiting"] == 0
    deleted = found["preview"]["overwrite"] + found["preview"]["maybe_overwrite"]
    assert set(counts) <= set(paths(deleted)) and found["gone"] == []
    assert set(counts) <= run(disk, draft)


def test_a_step_that_takes_an_exact_output_knows_its_jobs(client, app, disk):
    """The converter has other outputs, and runs again while the trials leave. The
    segmentation takes its output ``image``, which is exact: the plan names each image
    to come and each label on it, and the labels of the trials are none of them."""
    labels = [f"{IMAGE}/labels/trial_a", f"{IMAGE}/labels/trial_b"]
    convert = {"task": world.task("convert_other")}
    run(disk, document(world.workflow(extra=[trial("a", 0.3), trial("b", 0.7)]), convert=convert))
    again = convert | {"parameters": {"compression": "zstd"}}
    draft = document(world.workflow(), convert=again)
    found = preview(client, app, draft)
    steps = {step["step"]: step for step in found["preview"]["steps"]}
    assert steps["convert"]["jobs"] == 8 and steps["segment"]["waiting"] == 8
    deleted = paths(found["preview"]["overwrite"] + found["preview"]["maybe_overwrite"])
    assert len(deleted) == 8 + 8 + 8 + 4 + 2
    assert paths(found["gone"]) == labels
    after = run(disk, draft)
    assert set(deleted) - set(labels) <= after and not set(labels) & after


def test_an_exact_output_of_a_task_with_other_outputs_is_gone_with_its_step(client, app, disk):
    """Two steps of one task that has other outputs; one leaves, and Convert runs
    again. The step that stays writes its own label on each new image, and never the
    label of the step that left."""

    def other(name: str) -> dict:
        return {
            "id": name,
            "name": name.title(),
            "task": world.task("segment_other"),
            "parameters": {"label_name": name},
            "primary": world.IMAGES,
        }

    run(disk, document(world.workflow(extra=[other("s1"), other("s2")])))
    left = sorted(path for path, _ in disk.records if path.endswith("labels/s2"))
    assert len(left) == 8
    draft = document(
        world.workflow(extra=[other("s1")]), convert={"parameters": {"compression": "zstd"}}
    )
    found = preview(client, app, draft)
    assert paths(found["gone"]) == left
    after = run(disk, draft)
    assert not set(left) & after and f"{IMAGE}/labels/s1" in after


def test_the_reason_of_each_job_beside_the_effect(client, app, disk):
    """``reasons`` and ``step_reasons`` of the preview (docs/centre-pane-plan.md, S1):
    the threshold of the segmentation changed, and the later steps run after it."""
    found = preview(client, app, document(world.workflow()))
    assert {one["kind"] for one in found["reasons"]} == {"new"}
    assert [one["step"] for one in found["step_reasons"]] == [
        "convert",
        "segment",
        "measure",
        "well_table",
    ]
    run(disk, document(world.workflow()))
    found = preview(client, app, document(world.workflow()))
    assert found["reasons"] == [] and found["step_reasons"] == []

    found = preview(client, app, document(world.workflow(threshold=0.3)))
    assert len(found["reasons"]) == 8 + 8 + 4 and found["reasons_more"] == 0
    reason = next(one for one in found["reasons"] if one["primary"]["path"] == IMAGE)
    assert reason == {
        "step": "segment",
        "primary": {"path": IMAGE, "id": None},
        "kind": "changed",
        "nodes": [{"path": f"{IMAGE}/labels/nuclei", "id": None}],
        "task": None,
        "parameters": [{"name": "threshold", "before": 0.5, "now": 0.3}],
        "inputs": [],
    }
    steps = {one["step"]: one for one in found["step_reasons"]}
    assert set(steps) == {"segment", "measure", "well_table"}
    assert steps["segment"] == {
        "step": "segment",
        "new": 0,
        "changed": 8,
        "again": 0,
        "task": [],
        "parameters": [{"name": "threshold", "before": 0.5, "now": 0.3, "jobs": 8}],
        "inputs": [],
        "more": 0,
    }
    assert steps["measure"]["inputs"] == [{"name": "label", "after": ["segment"], "jobs": 8}]
    assert steps["well_table"]["inputs"] == [{"name": "tables", "after": ["measure"], "jobs": 4}]

    # With no ``new``, the preview has no effect and no reason.
    answer = client.post(f"/api/datasets/{NAME}/preview", json={"workflow": None}).json()
    assert "reasons" not in answer and "step_reasons" not in answer


def test_the_reason_of_one_node_has_no_limit(client, app, disk, monkeypatch):
    """``reasons_of``: the reason of the job that replaces one node, beyond the limit
    of ``reasons``."""
    run(disk, document(world.workflow()))
    monkeypatch.setattr(Application, "MAX_NEW", 1)
    draft = document(world.workflow(threshold=0.3))
    table = "plate.zarr/B/2/tables/well"
    body = {"workflow": draft, "new": True, "reasons_of": {"path": table, "id": None}}
    app.sync(NAME)
    answer = client.post(f"/api/datasets/{NAME}/preview", json=body).json()
    assert len(answer["reasons"]) == 1 and answer["reasons_more"] == 8 + 8 + 4 - 1
    (reason,) = answer["reasons_of"]
    assert reason["step"] == "well_table" and reason["nodes"] == [{"path": table, "id": None}]
    assert reason["inputs"] == [{"name": "tables", "after": ["measure"]}]
    # With no ``new`` too; a node that no job replaces has none.
    body = {"workflow": draft, "reasons_of": {"path": "plate.zarr"}}
    answer = client.post(f"/api/datasets/{NAME}/preview", json=body).json()
    assert answer["reasons_of"] == [] and "reasons" not in answer


def test_the_reason_of_a_label_that_a_new_name_replaces(client, app, disk):
    """``label_name`` nuclei -> cells: the run deletes the old label, and the reason
    of the old label is the change of the name."""
    run(disk, document(world.workflow()))
    parameters = {"label_name": "cells", "threshold": 0.5}
    draft = document(world.workflow(), segment={"parameters": parameters})
    label = f"{IMAGE}/labels/nuclei"
    app.sync(NAME)
    body = {"workflow": draft, "reasons_of": {"path": label, "id": None}}
    (reason,) = client.post(f"/api/datasets/{NAME}/preview", json=body).json()["reasons_of"]
    assert reason["step"] == "segment" and reason["kind"] == "changed"
    assert reason["nodes"] == [{"path": label, "id": None}]
    assert reason["parameters"] == [{"name": "label_name", "before": "nuclei", "now": "cells"}]


def test_the_jobs_of_one_step_in_the_next_run(client, app, disk):
    """``jobs_of`` of the preview (docs/centre-pane-plan.md, S2): what the next run
    does with each primary node of one step, with or without ``new``."""
    run(disk, document(world.workflow()))
    draft = document(world.workflow(), segment={"primary": world.IMAGES | {"where": ONE_IMAGE}})
    draft["steps"][1]["parameters"]["threshold"] = 0.3
    app.sync(NAME)
    body = {"workflow": draft, "jobs_of": "segment"}
    answer = client.post(f"/api/datasets/{NAME}/preview", json=body).json()
    assert answer["jobs_of"] == [{"primary": {"path": IMAGE, "id": None}, "outcome": "jobs"}]
    assert "reasons" not in answer
    body = {"workflow": draft, "new": True, "jobs_of": "measure"}
    found = client.post(f"/api/datasets/{NAME}/preview", json=body).json()["jobs_of"]
    assert len(found) == 8
    assert found[0] == {"primary": {"path": IMAGE, "id": None}, "outcome": "waiting"}
    # The other images have no label of segment now.
    assert {one["outcome"] for one in found[1:]} == {"blocked"}
    assert {one["text"] for one in found[1:]} == {"label gets no node"}
    # A step that the workflow does not have has none.
    body = {"workflow": draft, "jobs_of": "nowhere"}
    assert client.post(f"/api/datasets/{NAME}/preview", json=body).json()["jobs_of"] == []


def test_the_jobs_of_one_step_of_a_run(client, app):
    """``step`` of ``GET /api/runs/{run}`` (docs/centre-pane-plan.md, S2): the jobs of
    one step only, in their order, so that a large run does not come whole."""
    record = RunRecord(
        run=uuid.uuid4(),
        dataset=NAME,
        request=RunRequest(dataset=NAME),
        workflow={"scans": [], "steps": []},
        state="complete",
        started=datetime.now(UTC),
    )
    app.store.start_run(record)
    jobs = [
        JobRecord(
            run=record.run,
            job=uuid.uuid4(),
            hash=f"{number:064x}",
            state="done",
            step=step,
            primary={"path": f"plate.zarr/A/1/{number}"},
        )
        for number, step in enumerate(["segment", "measure", "segment"])
    ]
    app.store.add_jobs(jobs)
    every = client.get(f"/api/runs/{record.run}").json()["jobs"]
    assert [one["step"] for one in every] == ["segment", "measure", "segment"]
    answer = client.get(f"/api/runs/{record.run}", params={"step": "segment"}).json()
    assert [one["job"] for one in answer["jobs"]] == [str(jobs[0].job), str(jobs[2].job)]
    assert answer["run"] == str(record.run) and answer["number"] == 1
    assert client.get(f"/api/runs/{record.run}?step=nowhere").json()["jobs"] == []
