"""The parts of docs/selection.md and of the preview of docs/run.md that the plan
tests do not reach: the relations, the anchor, the tree of a condition, the answers
that are not final, and the groups ``not_seen`` and ``deleted``."""

import copy

from fractal_spec.models.workflow.common import Workflow

from .world import IMAGES, World, task, workflow

WELLS = [{"scan": "convert_init", "output": "well"}]
LABEL = {"related": [{"type": "derived_from", "from": [{"step": "segment", "output": "label"}]}]}


def step(id, name, secondary=None, primary=IMAGES, **parameters):
    return {
        "id": id,
        "name": id,
        "task": task(name),
        "parameters": parameters or {"table_name": id},
        "primary": primary,
        "secondary": secondary or {},
    }


def flow_with(*steps, change=None):
    """The workflow of the specification with more steps at its end."""
    flow = workflow().model_dump(mode="json", by_alias=True)
    flow["steps"] += copy.deepcopy(list(steps))
    if change is not None:
        change(flow["steps"])
    return Workflow.model_validate(flow)


def small():
    return World(rows="A", columns=[1, 2], fields=2)


def jobs_of(world, name):
    return [job for job in world.started if job.step == name]


def state(plan, name):
    one = next(one for one in plan.steps if one.step == name)
    return (one.jobs, one.exist, one.waiting, one.blocked, one.refused, one.closed)


def counts(world, flow, name):
    one = next(one for one in world.analysis(flow).selection_counts() if one.step == name)
    return (
        one.primary,
        one.final,
        {key: [(n.none, n.one, n.many) for n in value] for key, value in one.secondary.items()},
    )


# The relations ----------------------------------------------------------------------


def test_ancestor_of_gives_each_image_its_well():
    # "The related selection", the table of the relations.
    world = small()
    well = {"related": [{"type": "ancestor_of", "from": WELLS}]}
    flow = flow_with(step("in_well", "in_well", {"well": well}))
    plans = world.run(flow)
    found = {job.primary.node.path: job.secondary["well"].path for job in jobs_of(world, "in_well")}
    assert found == {f"plate.zarr/A/{c}/{f}": f"plate.zarr/A/{c}" for c in (1, 2) for f in (0, 1)}
    assert state(plans[-1], "in_well") == (0, 4, 0, 0, 0, True)
    assert counts(world, flow, "in_well") == (4, True, {"well": [(0, 4, 0)]})


def test_ancestor_of_returns_every_node_above_at_every_level():
    # With every node of the scan, the walk reaches the well and the plate: "A
    # secondary selection for one node must select exactly one node for a job. When
    # it selects two or more nodes, the engine refuses the job."
    world = small()
    both = {"related": [{"type": "ancestor_of", "from": [{"scan": "convert_init"}]}]}
    flow = flow_with(step("in_well", "in_well", {"well": both}))
    plans = world.run(flow)
    assert state(plans[-1], "in_well") == (0, 0, 0, 0, 4, True)
    assert {one.text for one in plans[-1].refused} == {"well takes one node, and gets 2"}
    assert not jobs_of(world, "in_well")
    assert counts(world, flow, "in_well")[2] == {"well": [(0, 0, 4)]}
    # The engine refuses one job and not the run: the other steps are closed.
    assert all(one.closed for one in plans[-1].steps)


def test_sibling_of_then_derived_from():
    # "The related selection", the table of the image with acquisition 0 in the well
    # of the job.
    world = small()
    world.values = lambda job, output: (
        {"acquisition": int(job.primary.node.id.split("/")[1])} if job.step == "convert" else {}
    )
    first = {
        "type": "sibling_of",
        "from": [{"step": "convert", "output": "image"}],
        "where": {"type": "equals", "attribute": "values.acquisition", "value": 0},
    }
    walk = {"related": [first, {"type": "derived_from", "from": [{"step": "measure"}]}]}
    flow = flow_with(step("compare", "compare", {"reference": walk}))
    plans = world.run(flow)
    found = {
        job.primary.node.path: job.secondary["reference"].path for job in jobs_of(world, "compare")
    }
    # A node is not its own sibling: the image with acquisition 0 gets no node.
    assert found == {
        "plate.zarr/A/1/1": "plate.zarr/A/1/0/tables/nuclei",
        "plate.zarr/A/2/1": "plate.zarr/A/2/0/tables/nuclei",
    }
    assert state(plans[-1], "compare") == (0, 2, 0, 2, 0, True)
    assert {one.text for one in plans[-1].blocked} == {"reference gets no node"}
    # The three numbers after each relation of the walk.
    assert counts(world, flow, "compare") == (4, True, {"reference": [(2, 2, 0), (2, 2, 0)]})
    # The condition reads a free value: no job of compare starts before the jobs of
    # convert and of measure are applied.
    assert all(state(plan, "compare")[0] == 0 for plan in plans[:3])
    assert not any(plan.deletes for plan in plans)


def test_an_anchor_starts_the_walk_at_another_node_argument():
    # "The related selection": the walk starts at the node of the anchor.
    world = small()
    table = {
        "anchor": "label",
        "related": [{"type": "derived_from", "from": [{"step": "measure", "output": "table"}]}],
    }
    flow = flow_with(step("both", "both", {"label": LABEL, "table": table}, table_name="both"))
    bad = "plate.zarr/A/2/1"
    plans = world.run(flow, lambda job: job.step == "segment" and job.primary.node.path == bad)
    found = {
        job.primary.node.path: (job.secondary["label"].path, job.secondary["table"].path)
        for job in jobs_of(world, "both")
    }
    assert found == {
        f"plate.zarr/A/{c}/{f}": (
            f"plate.zarr/A/{c}/{f}/labels/nuclei",
            f"plate.zarr/A/{c}/{f}/tables/nuclei",
        )
        for c, f in ((1, 0), (1, 1), (2, 0))
    }
    # The image with no label: the job of segment is not applied, so the answer is
    # not final and the candidate waits.
    assert state(plans[-1], "both") == (0, 3, 1, 0, 0, False)
    assert not any(plan.deletes for plan in plans)


def test_an_anchor_with_no_node_selects_no_node():
    # "What a selection must select": "With an anchor that got no node, the selection
    # selects no node." Segment leaves one image out, so its label never comes.
    world = small()
    table = {
        "anchor": "label",
        "related": [{"type": "derived_from", "from": [{"step": "measure", "output": "table"}]}],
    }
    out = {"type": "equals", "attribute": "path", "value": "plate.zarr/A/2/1"}

    flow = flow_with(
        step("both", "both", {"label": LABEL, "table": table}, table_name="both"),
        change=lambda steps: steps[1]["primary"].update(where={"not": out}),
    )
    plans = world.run(flow)
    assert state(plans[-1], "both") == (0, 3, 0, 1, 0, True)
    assert [(one.primary.path, one.text) for one in plans[-1].blocked if one.step == "both"] == [
        ("plate.zarr/A/2/1", "label gets no node")
    ]
    assert counts(world, flow, "both")[2] == {"label": [(1, 3, 0)], "table": [(1, 3, 0)]}


def test_a_from_selection_of_a_secondary_does_not_read_the_primary_node():
    # "The related selection": "a from selection does not read the primary node of
    # the job". Each image gets the one well that the condition selects, and an
    # exists and a list of values select by a free value of the scan.
    world = small()
    one = {
        "from": WELLS,
        "where": [
            {"type": "exists", "attribute": "values.row"},
            {"type": "equals", "attribute": "values.column", "value": ["2", "7"]},
        ],
    }
    flow = flow_with(step("in_well", "in_well", {"well": one}))
    world.run(flow)
    found = {job.secondary["well"].path for job in jobs_of(world, "in_well")}
    assert found == {"plate.zarr/A/2"} and len(jobs_of(world, "in_well")) == 4
    # With no condition the selection selects the two wells: each job is refused.
    flow = flow_with(step("in_well", "in_well", {"well": {"from": WELLS}}))
    plan = world.analysis(flow).plan()
    assert state(plan, "in_well")[4] == 4
    assert {one.text for one in plan.refused} == {"well takes one node, and gets 2"}
    # A node that the node argument does not accept refuses the job: "The engine
    # does not drop the node."
    plate = {"from": [{"scan": "convert_init", "output": "plate"}]}
    plan = world.analysis(flow_with(step("in_well", "in_well", {"well": plate}))).plan()
    assert {one.text for one in plan.refused} == {"well accepts a well, not the plate plate.zarr"}


# The tree of a condition -------------------------------------------------------------


def test_all_any_not_and_has_derived():
    # "The predicates": the images of the rows B and C, and one more image by its
    # path, without the images that the step check did not pass.
    world = World(rows="ABCD", columns=[1], fields=1)
    failed = "plate.zarr/C/1/0"
    world.values = lambda job, output: (
        {"qc": "failed" if job.primary.node.path == failed else "ok"} if job.step == "check" else {}
    )
    where = {
        "all": [
            {"type": "equals", "attribute": "role", "value": "image"},
            {
                "any": [
                    {"type": "equals", "attribute": "values.row", "value": ["B", "C"]},
                    {"type": "equals", "attribute": "path", "value": "plate.zarr/D/1/0"},
                ]
            },
            {
                "not": {
                    "type": "has_derived",
                    "from": [{"step": "check", "output": "verdict"}],
                    "where": {"type": "equals", "attribute": "values.qc", "value": "failed"},
                }
            },
        ]
    }

    def change(steps):
        steps[1]["primary"] = {"from": [{"step": "convert"}], "where": where}
        steps.insert(1, step("check", "check", table_name="verdict"))

    flow = flow_with(change=change)
    plans = world.run(flow)
    # A free value of the well is read on the image: "on the nearest ancestor that
    # has the key".
    assert {job.primary.node.path for job in jobs_of(world, "segment")} == {
        "plate.zarr/B/1/0",
        "plate.zarr/D/1/0",
    }
    # A has_derived on a step that is not closed is not final: no job of segment
    # starts before each job of check is applied.
    first = next(index for index, plan in enumerate(plans) if state(plan, "check")[5])
    assert all(state(plan, "segment")[0] == 0 for plan in plans[:first])
    assert not any(plan.deletes for plan in plans)
    assert all(one.closed for one in plans[-1].steps)


def test_a_step_on_each_well_by_role():
    # "The entries of from": the list of the scan holds the plate, the wells and the
    # units, and the condition selects the wells.
    wells = {
        "from": [{"scan": "convert_init"}],
        "where": {"type": "equals", "attribute": "role", "value": "well"},
    }
    flow = flow_with(change=lambda steps: steps[3].update(primary=wells))
    preview = World().analysis(flow).preview()
    assert state(preview, "well_table") == (0, 0, 96, 0, 0, False)
    assert not preview.refused and not preview.blocked


# The answers that are not final ------------------------------------------------------


def test_a_job_with_no_node_for_a_maybe_output_is_applied():
    # docs/apply.md: "An empty task output of a task with no exact output is valid."
    world = small()
    flow = flow_with(step("find", "find"))
    plans = world.run(flow)
    assert len(jobs_of(world, "find")) == 4 and state(plans[-1], "find") == (0, 4, 0, 0, 0, True)
    again = world.run(flow)
    assert len(again) == 1 and not again[0].jobs and not again[0].deletes


SPOT = {"related": [{"type": "descendant_of", "from": [{"step": "find", "output": "spot"}]}]}


def test_e9_no_job_on_one_node_of_a_maybe_output_while_its_step_is_open():
    """E9 of docs/bugs.md. "The three answers": an entry that gives the nodes of a
    maybe output has no final answer while a job of its step is not applied. One job
    of find fails. The well of that image has one spot, and the job of find that
    runs again adds a second one."""
    world = small()
    world.maybe = lambda job, output: ["spot_" + job.primary.node.path.rsplit("/", 1)[1]]
    flow = flow_with(
        step("find", "find"), step("use", "use", {"spot": SPOT}, primary={"from": WELLS})
    )
    bad = "plate.zarr/A/1/1"
    plans = world.run(flow, lambda job: job.step == "find" and job.primary.node.path == bad)
    assert not jobs_of(world, "use")
    assert state(plans[-1], "use")[:3] == (0, 0, 2) and not state(plans[-1], "use")[5]
    plans += world.run(flow)
    # Each well has two spots now: the engine refuses the two jobs, and no run
    # started a job that a later run had to delete.
    assert not jobs_of(world, "use") and not any(plan.deletes for plan in plans)
    assert state(plans[-1], "use") == (0, 0, 0, 0, 2, True)
    assert {one.text for one in plans[-1].refused} == {"spot takes one node, and gets 2"}


def test_e9_a_step_is_not_closed_while_a_step_of_a_secondary_selection_is_open():
    """docs/run.md, "The closed step": each step that a selection of the step names
    is closed, the secondary selections too. With one spot for each well, the jobs
    of use wait for the last job of find."""
    world = small()
    world.maybe = lambda job, output: ["spot"] if job.primary.node.path.endswith("/0") else []
    flow = flow_with(
        step("find", "find"), step("use", "use", {"spot": SPOT}, primary={"from": WELLS})
    )
    bad = "plate.zarr/A/1/1"
    plans = world.run(flow, lambda job: job.step == "find" and job.primary.node.path == bad)
    assert not jobs_of(world, "use") and not state(plans[-1], "use")[5]
    plans = world.run(flow)
    assert len(jobs_of(world, "use")) == 2 and not any(plan.deletes for plan in plans)
    assert all(one.closed for one in plans[-1].steps)
    again = world.run(flow)
    assert len(again) == 1 and not again[0].jobs and not again[0].deletes


def test_e9_the_nodes_of_a_task_with_other_outputs_are_not_known_before_its_jobs():
    """ "The three answers": an entry that gives the nodes of a step whose task has
    ``other_outputs: true``. This engine waits for each job of such a step."""
    world = small()
    every = {"related": [{"type": "derived_from", "from": [{"step": "segment"}]}]}

    def change(steps):
        steps[1]["task"] = task("segment_other")
        steps[2]["secondary"]["label"] = every

    flow = flow_with(change=change)
    bad = "plate.zarr/A/1/1"
    plans = world.run(flow, lambda job: job.step == "segment" and job.primary.node.path == bad)
    assert not jobs_of(world, "measure") and state(plans[-1], "measure")[:3] == (0, 0, 4)
    plans = world.run(flow)
    assert len(jobs_of(world, "measure")) == 4 and not any(plan.deletes for plan in plans)


# The preview: not seen and deleted ---------------------------------------------------


def paths(refs):
    return {ref.path for ref in refs}


def test_the_group_not_seen():
    # docs/run.md, "The preview": "The job of the node runs again, and the node comes
    # from a node of a scan that the last probe did not return."
    world = small()
    world.run(workflow())
    unit = world.records[("plate.zarr/A/2", "unit/0")]
    seen = {"convert_init": world.lists["convert_init"] - {unit.hash}}
    # With no change of the workflow no job runs again: nothing is in a group.
    same = world.analysis(workflow(), last_probe=seen).preview()
    assert not (same.not_seen or same.overwrite or same.deleted or same.maybe_overwrite)
    preview = world.analysis(workflow(threshold=0.2), last_probe=seen).preview()
    assert paths(preview.not_seen) == {
        "plate.zarr/A/2/0/labels/nuclei",
        "plate.zarr/A/2/0/tables/nuclei",
        # The table of the well comes from a table that is not seen and from one
        # that is in overwrite: "the node is in the first of these groups".
        "plate.zarr/A/2/tables/well",
    }
    assert paths(preview.overwrite) == {
        f"plate.zarr/A/{c}/{f}/{kind}/nuclei"
        for c, f in ((1, 0), (1, 1), (2, 1))
        for kind in ("labels", "tables")
    } | {"plate.zarr/A/1/tables/well"}
    assert not preview.deleted and not preview.maybe_overwrite
    # A node is in one group only.
    assert not paths(preview.not_seen) & paths(preview.overwrite)


def test_the_group_deleted_for_a_node_of_a_scan_that_left_the_workflow():
    # "Deleted. No job creates the node again. For example, the workflow no longer
    # has the step or the scan of the node."
    world = small()
    world.run(workflow())
    flow = workflow().model_dump(mode="json", by_alias=True)
    flow["scans"][0]["id"] = "other_scan"
    flow["steps"] = []
    preview = world.analysis(Workflow.model_validate(flow)).preview()
    everything = {(record.path, record.id) for record in world.records.values()} - {(".", None)}
    assert {(ref.path, ref.id) for ref in preview.deleted} == everything
    assert not (preview.overwrite or preview.not_seen or preview.maybe_overwrite)


def test_the_counts_of_a_step_that_selects_from_a_step_with_no_node():
    # "The selection counts": "The selection counts are zero for a step that selects
    # from a step with no node." A plate with no unit: convert has no candidate.
    empty = World(rows="A", columns=[1], fields=0)
    assert counts(empty, workflow(), "convert") == (0, True, {})
    assert counts(empty, workflow(), "segment") == (0, True, {})
    assert counts(empty, workflow(), "measure") == (0, True, {})
    # Before a run this engine counts the predicted nodes, and ``final`` is false
    # (note 8 of docs/spec-notes.md).
    world = small()
    assert counts(world, workflow(), "segment") == (4, False, {})
    assert counts(world, workflow(), "measure") == (4, False, {"label": [(0, 4, 0)]})
    world.run(workflow())
    assert counts(world, workflow(), "measure") == (4, True, {"label": [(0, 4, 0)]})
    assert counts(world, workflow(), "well_table") == (2, True, {"tables": [(0, 0, 2)]})
