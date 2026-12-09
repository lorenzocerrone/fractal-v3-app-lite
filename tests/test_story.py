"""The whole story with real processes: the example task package, the harness, the
system tasks, the local runner, the engine and the application."""

import copy
import json
import sys
from pathlib import Path

import pytest
from fractal_app_lite import Application, Refused
from fractal_runner_local import LocalRunner

TASK = {"package": "example-tasks", "version": "1.0.0"}
IMAGES = {"from": [{"step": "convert", "output": "image"}]}


def workflow(raw, threshold=0.5):
    return {
        "scans": [
            {
                "id": "convert_init",
                "task": TASK | {"name": "convert_init"},
                "parameters": {"raw_path": str(raw), "plate_name": "plate"},
            }
        ],
        "steps": [
            {
                "id": "convert",
                "name": "Convert",
                "task": TASK | {"name": "convert_compute"},
                "parameters": {},
                "primary": {"from": [{"scan": "convert_init", "output": "unit"}]},
            },
            {
                "id": "segment",
                "name": "Segment",
                "task": TASK | {"name": "segment"},
                "parameters": {"label_name": "nuclei", "threshold": threshold},
                "primary": IMAGES,
            },
            {
                "id": "measure",
                "name": "Measure",
                "task": TASK | {"name": "measure"},
                "parameters": {"table_name": "nuclei"},
                "primary": IMAGES,
                "secondary": {
                    "label": {
                        "related": [
                            {
                                "type": "derived_from",
                                "from": [{"step": "segment", "output": "label"}],
                            }
                        ]
                    }
                },
            },
            {
                "id": "well_table",
                "name": "Well table",
                "task": TASK | {"name": "well_table"},
                "parameters": {"table_name": "well"},
                "primary": {"from": [{"scan": "convert_init", "output": "well"}]},
                "secondary": {
                    "tables": {
                        "related": [
                            {
                                "type": "descendant_of",
                                "from": [{"step": "measure", "output": "table"}],
                            }
                        ]
                    }
                },
            },
        ],
    }


@pytest.fixture
def story(tmp_path):
    home, raw = tmp_path / "home", tmp_path / "raw"
    runner = LocalRunner(home / "work", Path(sys.executable).parent)
    app = Application(home, runner)
    runner.command(["example-tasks", "make-raw", str(raw), "AB", "2", "2"])
    app.register_command("example-tasks")
    app.register_dataset("screen", str(tmp_path / "screen"))
    return app, raw, tmp_path / "screen"


def counts(record):
    return {one.step: (one.done, one.failed, one.exist, one.closed) for one in record.counts}


def kinds(app):
    found = {}
    for record in app.store.node_records("screen"):
        found[record.type] = found.get(record.type, 0) + 1
    return found


def test_the_story(story):
    app, raw, folder = story
    assert kinds(app) == {"collection": 1}
    app.write_workflow("screen", workflow(raw))
    # A run starts no probe: the server refuses the run while the scan has not probed.
    with pytest.raises(Refused, match="has not probed"):
        app.start_run("screen")
    probe = app.scan("screen")[0]
    assert probe.error is None, probe.error
    assert probe.state == "done" and probe.applied and len(probe.result.new) == 1 + 4 + 8
    assert app.check("screen") == []
    preview = app.analysis("screen").preview()
    assert [one.jobs for one in preview.steps] == [8, 0, 0, 0]

    # The first run.
    record = app.run("screen")
    assert record.state == "complete", app.store.run(record.run)["error"]
    assert counts(record) == {
        "convert": (8, 0, 8, True),
        "segment": (8, 0, 8, True),
        "measure": (8, 0, 8, True),
        "well_table": (4, 0, 4, True),
    }
    assert kinds(app) == {
        "collection": 1,
        "plate": 1,
        "well": 4,
        "auxiliary": 8,
        "image": 8,
        "label": 8,
        "table": 20,  # a ROI table of segment and a table of measure an image, one a well
    }
    assert (folder / "plate.zarr/A/1/0/labels/nuclei/0/zarr.json").exists()
    # After a complete run, a second run starts no job and deletes no node.
    record = app.run("screen")
    assert record.state == "complete" and record.deleted == 0
    assert not app.store.job_records(record.run)
    # The sync returns the records that the applies stored.
    before = app.store.node_records("screen")
    result = app.sync("screen")
    assert app.store.node_records("screen") == before
    assert not result.missing and not result.unlisted
    assert app.check("screen") == [] and app.analysis("screen").plan().jobs == ()

    # A new parameter: the run deletes 8 labels, 8 + 8 + 4 tables (of segment, of
    # measure, of the wells), and creates them again.
    app.write_workflow("screen", workflow(raw, threshold=0.3))
    preview = app.analysis("screen").preview()
    assert len(preview.overwrite) == 28 and not preview.deleted
    record = app.run("screen")
    assert record.state == "complete" and record.deleted == 28
    assert counts(record)["convert"] == (0, 0, 8, True)
    assert counts(record)["segment"] == (8, 0, 8, True)

    # A user deletes one table of measure: the table of its well goes with it.
    nodes = [{"path": "plate.zarr/B/2/1/tables/nuclei"}]
    assert [ref.path for ref in app.nodes_to_delete("screen", nodes)] == [
        "plate.zarr/B/2/1/tables/nuclei",
        "plate.zarr/B/2/tables/well",
    ]
    assert len(app.delete_nodes("screen", nodes).removed) == 2
    assert not (folder / "plate.zarr/B/2/tables/well").exists()
    record = app.run("screen")
    assert record.state == "complete"
    assert [one.step for one in app.store.job_records(record.run)] == ["measure", "well_table"]

    # A scan with no change, then a new raw file: one new unit, and only its jobs run.
    assert app.scan("screen")[0].result.same == 13
    app.runner.command(["example-tasks", "make-raw", str(raw), "AB", "2", "3"])
    result = app.scan("screen")[0].result
    # The files are written again, so each unit has a new value.
    assert len(result.new) == 4 and len(result.changed) == 8 and result.same == 5
    record = app.run("screen")
    assert record.state == "complete" and kinds(app)["image"] == 12


def test_a_task_that_fails_and_a_temporary_step(story):
    app, raw, _ = story
    flow = workflow(raw, threshold=2)
    app.write_workflow("screen", flow)
    app.scan("screen", ["convert_init"])
    # The limits of the threshold are in the schema of the task: the server refuses
    # the value before the run (X3).
    assert app.check("screen")[0].startswith("the parameters of the step segment")
    with pytest.raises(Refused, match="the parameters of the step segment"):
        app.start_run("screen")
    # A manifest that does not state the limits: the task refuses the value when it
    # runs, and each of its jobs fails.
    manifest = json.loads(app.runner.command(["example-tasks", "manifest"]))
    segment = next(one for one in manifest["tasks"] if one["name"] == "segment")
    segment["parameters"]["properties"]["threshold"] = {"type": "number", "default": 0.5}
    app.register_manifest(manifest)
    record = app.run("screen")
    assert record.state == "incomplete"
    assert counts(record)["segment"] == (0, 8, 0, False)
    failed = [one for one in app.store.job_records(record.run) if one.state == "failed"]
    assert "ParametersNotValid: the parameters of segment: threshold: " in failed[0].error
    assert "Traceback" in app.runner.log("screen", failed[0].job)
    # The run that continues, with measure as a temporary step.
    flow = copy.deepcopy(workflow(raw))
    flow["steps"][2]["temporary"] = True
    app.write_workflow("screen", flow)
    record = app.run("screen")
    assert record.state == "complete"
    assert counts(record)["convert"] == (0, 0, 8, True)
    states = [one.state for one in app.store.node_records("screen") if one.type == "table"]
    # The tables of measure lose their data; the ROI tables of segment and the tables
    # of the wells keep it.
    assert states.count("no_data") == 8 and states.count("data") == 8 + 4
    assert app.run("screen").state == "complete"
    assert app.sync("screen").missing == ()


def test_the_refusals(story):
    app, raw, _ = story
    with pytest.raises(Refused, match="exists"):
        app.register_dataset("screen", "/somewhere")
    flow = workflow(raw)
    flow["steps"][1]["parameters"] = {"threshold": "high"}
    flow["steps"][2]["primary"] = {"from": [{"step": "convert", "output": "picture"}]}
    flow["steps"][3]["task"] = TASK | {"name": "no_such_task"}
    app.write_workflow("screen", flow)
    reasons = app.check("screen")
    assert len(reasons) == 4
    assert reasons[0].startswith("the parameters of the step segment")
    assert "names a task that no manifest has" in reasons[1]
    assert reasons[2] == "the step measure names the output picture, which convert does not declare"
    assert reasons[3] == "the scan convert_init has not probed: send a scan request"
    app.write_workflow("screen", {"steps": [{"id": "x"}]})
    assert app.check("screen")[0].startswith("the workflow is not valid")
    with pytest.raises(Refused, match="no scan other"):
        app.write_workflow("screen", workflow(raw))
        app.scan("screen", ["other"])


def test_a1_a_refused_user_delete_does_not_block_the_next_run(story):
    """A1 of docs/bugs.md, with the real system task: it refuses the folder
    ``fractal`` in another case, changes nothing, and the delete is not left stored."""
    app, raw, folder = story
    app.write_workflow("screen", workflow(raw))
    app.scan("screen")
    ledger = (folder / "fractal" / "ledger.jsonl").read_text()
    with pytest.raises(Refused, match="not the path of a node"):
        app.delete_nodes("screen", [{"path": "plate.zarr/A/1"}, {"path": "Fractal"}])
    assert (folder / "fractal" / "ledger.jsonl").read_text() == ledger
    assert app.store.stored_deletes("screen") == []
    record = app.run("screen")
    assert record.state == "complete", app.store.run(record.run)["error"]
