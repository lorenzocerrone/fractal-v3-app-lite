"""The plan on the dataset ``screen``: one plate, 96 wells, 384 images. The numbers
are the numbers of the pages of the specification."""

from fractal_engine import delete_cascade
from fractal_spec.models.node.common import NodeRef
from fractal_spec.models.workflow.common import Workflow

from .world import IMAGES, World, task, workflow


def states(plan):
    return {
        one.step: (one.jobs, one.exist, one.waiting, one.blocked, one.refused, one.closed)
        for one in plan.steps
    }


def test_the_preview_of_a_new_dataset():
    # docs/run.md, "The preview": the jobs of the later steps wait.
    preview = World().analysis(workflow()).preview()
    assert states(preview) == {
        "convert": (384, 0, 0, 0, 0, False),
        "segment": (0, 0, 384, 0, 0, False),
        "measure": (0, 0, 384, 0, 0, False),
        "well_table": (0, 0, 96, 0, 0, False),
    }
    assert not preview.deleted and not preview.overwrite


def test_a_run_with_failed_jobs_and_the_run_that_continues():
    # docs/run.md, "What does not stop a run": segment fails on 2 images of B/3.
    world, flow = World(), workflow()
    bad = {"plate.zarr/B/3/0", "plate.zarr/B/3/1"}
    plans = world.run(flow, lambda job: job.step == "segment" and job.primary.node.path in bad)
    # A plan holds the 2 jobs of segment that are not applied; the loop starts a job
    # with one hash one time in a run.
    assert [len(plan.jobs) for plan in plans] == [384, 384, 382 + 2, 95 + 2, 2]
    assert states(plans[-1]) == {
        "convert": (0, 384, 0, 0, 0, True),
        "segment": (2, 382, 0, 0, 0, False),
        "measure": (0, 382, 2, 0, 0, False),
        "well_table": (0, 95, 1, 0, 0, False),
    }
    assert (world.count("label"), world.count("table")) == (382, 382 + 95)
    # The next run creates the 2 jobs of segment again, and then the jobs that waited.
    plans = world.run(flow)
    assert [len(plan.jobs) for plan in plans] == [2, 2, 1, 0]
    assert all(state[-1] for state in states(plans[-1]).values())
    # After a complete run, a second run starts no job and deletes no node.
    again = world.run(flow)
    assert len(again) == 1 and not again[0].jobs and not again[0].deletes


def test_a_new_parameter():
    # docs/run.md, "The current node": the run deletes 384 labels, 384 tables of
    # measure and 96 tables of well_table, and creates them again.
    world = World()
    world.run(workflow())
    preview = world.analysis(workflow(threshold=0.2)).preview()
    assert len(preview.overwrite) == 384 + 384 + 96 and not preview.deleted
    plans = world.run(workflow(threshold=0.2))
    assert len(plans[0].deletes) == 384 + 384 + 96
    assert [len(plan.jobs) for plan in plans] == [384, 384, 96, 0]
    assert (world.count("image"), world.count("label"), world.count("table")) == (384, 384, 480)


def test_a_step_that_leaves_the_workflow():
    world = World(rows="AB", columns=[1, 2], fields=2)
    world.run(workflow())
    flow = workflow().model_dump(mode="json", by_alias=True)
    flow["steps"] = flow["steps"][:2]
    preview = world.analysis(Workflow.model_validate(flow)).preview()
    assert len(preview.deleted) == 8 + 4 and not preview.overwrite


def test_a_step_on_a_part_of_the_dataset():
    # docs/workflow.md, "A node that a step leaves out": segment leaves row H out.
    world = World()
    where = {"not": {"type": "equals", "attribute": "values.row", "value": "H"}}
    plans = world.run(workflow(segment_where=where))
    assert states(plans[-1]) == {
        "convert": (0, 384, 0, 0, 0, True),
        "segment": (0, 336, 0, 0, 0, True),
        "measure": (0, 336, 0, 48, 0, True),
        "well_table": (0, 84, 0, 12, 0, True),
    }
    assert plans[-1].blocked[0].text == "label gets no node"
    # WD1: without the condition, the jobs of the rows A to G have the same hash.
    plans = world.run(workflow())
    assert [len(plan.jobs) for plan in plans] == [48, 48, 12, 0] and not plans[0].deletes


def test_other_parameters_for_some_nodes():
    # docs/workflow.md: a second step with the same task, a filter and a source.
    world = World(rows="AB", columns=[1, 2], fields=2)
    world.run(workflow())
    flow = workflow().model_dump(mode="json", by_alias=True)
    low = {"type": "equals", "attribute": "path", "value": ["plate.zarr/B/2/0"]}
    flow["filters"] = {"low_signal": low}
    flow["sources"] = {
        "labels": [
            {"step": "segment", "output": "label"},
            {"step": "segment-low", "output": "label"},
        ]
    }
    segment = flow["steps"][1]
    segment["primary"]["where"] = {"not": {"filter": "low_signal"}}
    flow["steps"].insert(
        2,
        segment
        | {
            "id": "segment-low",
            "primary": IMAGES | {"where": {"filter": "low_signal"}},
            "parameters": {"label_name": "nuclei", "threshold": 0.2},
        },
    )
    flow["steps"][3]["secondary"]["label"]["related"][0]["from"] = [{"source": "labels"}]
    plans = world.run(Workflow.model_validate(flow))
    # The label of B/2/0, its table and the table of its well: deleted, created again.
    assert {ref.path for ref in plans[0].deletes} == {
        "plate.zarr/B/2/0/labels/nuclei",
        "plate.zarr/B/2/0/tables/nuclei",
        "plate.zarr/B/2/tables/well",
    }
    assert [job.step for job in world.started[-3:]] == ["segment-low", "measure", "well_table"]
    assert all(state[-1] for state in states(plans[-1]).values())


def test_a_refused_candidate():
    world = World(rows="A", columns=[1], fields=1)
    flow = workflow().model_dump(mode="json", by_alias=True)
    flow["steps"][1]["parameters"] = {"threshold": 0.5}  # label_name is required
    flow["steps"][3]["primary"] = {"from": [{"scan": "convert_init"}]}  # also a plate, a unit
    plans = world.run(Workflow.model_validate(flow))
    texts = {(one.step, one.primary.path, one.primary.id): one.text for one in plans[-1].refused}
    assert "label_name" in texts[("segment", "plate.zarr/A/1/0", None)]
    assert texts[("well_table", "plate.zarr", None)].startswith("well accepts a well")
    assert states(plans[-1])["measure"][3] == 1  # blocked: the image has no label


def test_a_temporary_step():
    # docs/clear.md: the clear removes the data of the tables of measure when
    # well_table is closed. A new parameter of well_table makes the data again.
    world = World(rows="A", columns=[1, 2], fields=2)
    plans = world.run(workflow(temporary=True))
    assert [len(plan.clears) for plan in plans] == [0, 0, 0, 0, 4, 0]
    assert sum(record.state == "no_data" for record in world.records.values()) == 4
    assert len(world.run(workflow(temporary=True))) == 1  # nothing to do
    flow = workflow(temporary=True).model_dump(mode="json", by_alias=True)
    flow["steps"][3]["parameters"] = {"table_name": "summary"}
    plans = world.run(Workflow.model_validate(flow))
    rounds = [
        ([job.step for job in plan.jobs], len(plan.deletes), len(plan.clears)) for plan in plans
    ]
    assert rounds == [
        (["measure"] * 4, 2, 0),  # the old tables of the wells go, the data comes again
        (["well_table"] * 2, 0, 0),
        ([], 0, 4),
        ([], 0, 0),
    ]


def test_the_selection_counts():
    world = World(rows="A", columns=[1, 2], fields=2)
    counts = {one.step: one for one in world.analysis(workflow()).selection_counts()}
    # Before a run, the counts hold the nodes that the predictor names.
    assert counts["segment"].primary == 4 and not counts["measure"].final
    assert counts["measure"].secondary["label"][0].model_dump() == {"none": 0, "one": 4, "many": 0}
    world.run(workflow())
    counts = {one.step: one for one in world.analysis(workflow()).selection_counts()}
    assert counts["well_table"].secondary["tables"][0].model_dump() == {
        "none": 0,
        "one": 0,
        "many": 2,
    }
    assert counts["convert"].secondary["well"][0].one == 4 and counts["measure"].final


def test_a_delete_that_a_user_starts():
    # docs/delete.md: the user deletes one label. The table of measure and the table
    # of the well were created from it.
    world = World(rows="A", columns=[1], fields=2)
    world.run(workflow())
    label = NodeRef(path="plate.zarr/A/1/0/labels/nuclei")
    nodes = delete_cascade(list(world.records.values()), [label, NodeRef(path="not/a/node")])
    assert [node.path for node in nodes] == [
        "not/a/node",
        "plate.zarr/A/1/0/labels/nuclei",
        "plate.zarr/A/1/0/tables/nuclei",
        "plate.zarr/A/1/tables/well",
    ]
    world._delete(nodes[1:])
    assert [job.step for job in world.run(workflow())[0].jobs] == ["segment"]


def test_a_new_step_with_the_same_task():
    world = World(rows="A", columns=[1], fields=1)
    twin = {
        "id": "segment-again",
        "name": "Again",
        "task": task("segment"),
        "parameters": {"label_name": "nuclei", "threshold": 0.5},
        "primary": IMAGES,
    }
    plans = world.run(workflow(extra=[twin]))
    assert [one.text for one in plans[-1].refused] == [
        "a job of the step segment has the same hash"
    ]
