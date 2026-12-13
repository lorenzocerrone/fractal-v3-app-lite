"""The reason of each job of the next run (docs/centre-pane-plan.md, S1): the plan
decides by the hash of a job, and the reason compares the job with the record of
the job of before."""

from fractal_spec.models.workflow.common import Workflow

from .world import DEFINITIONS, IMAGES, World, task, workflow


def by_step(reasons):
    found: dict[str, list] = {}
    for reason in reasons:
        found.setdefault(reason.step, []).append(reason)
    return found


def test_a_new_dataset_has_new_jobs_only():
    reasons = World(rows="A", columns=[1], fields=2).analysis(workflow()).reasons()
    # The jobs of convert, and the ones that wait for them.
    assert {(one.step, one.kind) for one in reasons} == {
        ("convert", "new"),
        ("segment", "new"),
        ("measure", "new"),
        ("well_table", "new"),
    }
    assert len(reasons) == 2 + 2 + 2 + 1
    assert all(not one.nodes and not one.parameters and not one.inputs for one in reasons)


def test_a_new_parameter_and_the_steps_after_it():
    world = World(rows="A", columns=[1], fields=2)
    world.run(workflow())
    assert world.analysis(workflow()).reasons() == []
    found = by_step(world.analysis(workflow(threshold=0.2)).reasons())
    assert set(found) == {"segment", "measure", "well_table"}
    segment = found["segment"]
    assert [one.primary.path for one in segment] == ["plate.zarr/A/1/0", "plate.zarr/A/1/1"]
    assert {one.kind for one in segment} == {"changed"}
    assert segment[0].parameters == [{"name": "threshold", "before": 0.5, "now": 0.2}]
    assert segment[0].inputs == {} and segment[0].task is None
    assert [node.path for node in segment[0].nodes] == ["plate.zarr/A/1/0/labels/nuclei"]
    # Measure takes the labels of now, which segment makes again; well_table takes
    # the tables of measure.
    assert [one.inputs for one in found["measure"]] == [{"label": ["segment"]}] * 2
    assert found["measure"][0].parameters == []
    assert found["well_table"][0].inputs == {"tables": ["measure"]}


def test_a_parameter_that_leaves_and_a_new_version_of_the_task(monkeypatch):
    world = World(rows="A", columns=[1], fields=1)
    world.run(workflow())
    newer = ("example-tasks", "segment", "2.0.0")
    monkeypatch.setitem(DEFINITIONS, newer, DEFINITIONS[("example-tasks", "segment", "1.0.0")])
    flow = workflow().model_dump(mode="json", by_alias=True)
    flow["steps"][1]["task"]["version"] = "2.0.0"
    flow["steps"][1]["parameters"] = {"label_name": "nuclei", "smallest": 40}
    (reason,) = by_step(world.analysis(Workflow.model_validate(flow)).reasons())["segment"]
    assert reason.task == ("1.0.0", "2.0.0")
    # A side with no value has no key.
    assert reason.parameters == [
        {"name": "smallest", "now": 40},
        {"name": "threshold", "before": 0.5},
    ]


def test_a_step_with_the_same_task_is_not_the_job_of_before():
    # A trial of the segmentation on the same image: when its threshold is the one
    # of now, it is no nearer than the job of the step, whose label is at the place
    # of the label of now.
    world = World(rows="A", columns=[1], fields=1)
    trial = {
        "id": "trial",
        "name": "Trial",
        "task": task("segment"),
        "parameters": {"label_name": "trial", "threshold": 0.3},
        "primary": IMAGES,
    }
    world.run(workflow(extra=[trial]))
    (reason,) = by_step(world.analysis(workflow(threshold=0.3)).reasons())["segment"]
    assert [node.path for node in reason.nodes] == ["plate.zarr/A/1/0/labels/nuclei"]
    assert reason.parameters == [{"name": "threshold", "before": 0.5, "now": 0.3}]


def test_a_new_step_with_the_task_of_a_step_that_changed_is_new():
    # One edit: a new threshold for segment, and a trial with the same task. The job
    # of before answers for segment, whose label is at its place; the trial writes
    # elsewhere, never ran, and replaces nothing.
    world = World(rows="A", columns=[1], fields=1)
    world.run(workflow())
    trial = {
        "id": "trial",
        "name": "Trial",
        "task": task("segment"),
        "parameters": {"label_name": "trial", "threshold": 0.3},
        "primary": IMAGES,
    }
    found = by_step(world.analysis(workflow(threshold=0.3, extra=[trial])).reasons())
    (segment,) = found["segment"]
    assert segment.kind == "changed"
    assert [node.path for node in segment.nodes] == ["plate.zarr/A/1/0/labels/nuclei"]
    (new,) = found["trial"]
    assert new.kind == "new" and new.nodes == () and new.parameters == []


def test_a_parameter_that_moves_the_output_is_a_change():
    # The label has a new name, at a new place: the job of before is still the one
    # of the step.
    world = World(rows="A", columns=[1], fields=1)
    world.run(workflow())
    flow = workflow().model_dump(mode="json", by_alias=True)
    flow["steps"][1]["parameters"] = {"label_name": "cells", "threshold": 0.5}
    (reason,) = by_step(world.analysis(Workflow.model_validate(flow)).reasons())["segment"]
    assert reason.kind == "changed"
    assert [node.path for node in reason.nodes] == ["plate.zarr/A/1/0/labels/nuclei"]
    assert reason.parameters == [{"name": "label_name", "before": "nuclei", "now": "cells"}]


def test_a_value_is_compared_as_the_hash_reads_it():
    # True == 1 in Python, and not in the hash of a job.
    world = World(rows="A", columns=[1], fields=1)
    world.run(workflow(threshold=1))
    (reason,) = by_step(world.analysis(workflow(threshold=True)).reasons())["segment"]
    assert reason.parameters == [{"name": "threshold", "before": 1, "now": True}]


def test_the_data_of_a_temporary_step_made_again():
    # docs/clear.md: a new parameter of well_table needs the tables of measure, whose
    # data the clear removed. Measure has the job of before: its reason is "again".
    world = World(rows="A", columns=[1, 2], fields=2)
    world.run(workflow(temporary=True))
    flow = workflow(temporary=True).model_dump(mode="json", by_alias=True)
    flow["steps"][3]["parameters"] = {"table_name": "summary"}
    found = by_step(world.analysis(Workflow.model_validate(flow)).reasons())
    assert set(found) == {"measure", "well_table"}
    assert {one.kind for one in found["measure"]} == {"again"}
    assert found["measure"][0].nodes[0].path.endswith("/tables/nuclei")
    assert found["well_table"][0].parameters == [
        {"name": "table_name", "before": "well", "now": "summary"}
    ]
