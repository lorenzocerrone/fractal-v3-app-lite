"""The predict request and the prediction of docs/output.md."""

import copy

import pytest
from fractal_predictor import Refused, predict, predict_scan
from fractal_spec.models.task.common import PredictRequest, ScanTask

REQUEST = {
    "task": {"package": "example-tasks", "name": "segment", "version": "1.0.0"},
    "definition": {
        "name": "segment",
        "command": "segment",
        "ome_zarr_version": "1.0",
        "primary": {"name": "image", "accepts": {"type": "multiscale", "role": "image"}},
        "secondary": {
            "container": {
                "accepts": {"type": "collection"},
                "writable": True,
                "default": {"parent_of": "image"},
            }
        },
        "parameters": {
            "type": "object",
            "required": ["label_name"],
            "properties": {"label_name": {"type": "string"}, "threshold": {"type": "number"}},
        },
        "outputs": {
            "label": {
                "promise": "exact",
                "type": "multiscale",
                "role": "label",
                "in": "container",
                "name": "{image.name}_{label_name}",
                "path": "{image.name}_{label_name}.zarr",
            }
        },
        "other_outputs": False,
    },
    "parameters": {"label_name": "nuclei", "threshold": 0.5},
    "primary": {
        "name": "image",
        "node": {
            "path": "plate/A1/0.zarr",
            "type": "multiscale",
            "name": "0",
            "role": "image",
            "hash": "3369021edd6d2b9ae6e2df0c36874d0557aadcc8c378688cc8077f86901d5c76",
        },
    },
    "ancestors": [
        {
            "path": "plate/A1",
            "type": "collection",
            "name": "A1",
            "role": "well",
            "hash": "9917a9ae7b85a38edda16ce60781c2b5c1fcc3730bd68d632a4f5598cfe2e563",
        }
    ],
}
PREDICTION = {
    "type": "prediction",
    "parameters": {"label_name": "nuclei", "threshold": 0.5},
    "secondary": {"container": {"path": "plate/A1", "id": None}},
    "job_hash": "4a8a615e920c0c49a59eaa9c3f1e30ce800ea9b974d831c1954a42d91fc26448",
    "outputs": {
        "label": {
            "type": "multiscale",
            "role": "label",
            "name": "0_nuclei",
            "path": "plate/A1/0_nuclei.zarr",
            "parent": {"path": "plate/A1", "id": None},
            "hash": "c100d623c54de1b3fbe8e9e365c00e58371c869be0841aa2dff7f6c5eeecd708",
        }
    },
    "maybe": [],
    "readable": ["image.name", "container.name", "label_name"],
}


def ask(**changes):
    request = copy.deepcopy(REQUEST) | changes
    return predict(PredictRequest.model_validate(request)).model_dump(mode="json")


def test_the_example_of_the_page():
    assert ask() == PREDICTION


def test_a_parameter_that_is_a_template():
    answer = ask(parameters={"label_name": "{image.name}_nuclei"})
    assert answer["parameters"] == {"label_name": "0_nuclei"}
    assert answer["outputs"]["label"]["path"] == "plate/A1/0_0_nuclei.zarr"


def test_a_parameter_that_no_template_reads_can_hold_a_brace():
    answer = ask(parameters={"label_name": "nuclei", "note": "{anything}"})
    assert answer["parameters"]["note"] == "{anything}"


def test_refusals():
    assert ask(parameters={}) == {
        "type": "refusal",
        "text": "a template of an output reads label_name, and the step does not write it",
    }
    assert ask(parameters={"label_name": "../x"})["type"] == "refusal"
    assert ask(parameters={"label_name": "{well.name}"})["type"] == "refusal"
    # The default node finds none: the image has no node above it.
    assert ask(ancestors=[])["type"] == "refusal"


def test_a_bound_node_takes_the_place_of_the_default():
    plate = {
        "path": "labels",
        "type": "collection",
        "name": "labels",
        "role": "plate",
        "hash": "a" * 64,
    }
    answer = ask(secondary={"container": plate})
    assert answer["outputs"]["label"]["path"] == "labels/0_nuclei.zarr"
    assert answer["job_hash"] != PREDICTION["job_hash"]


def test_the_exact_output_of_a_scan_task():
    scan_task = ScanTask.model_validate(
        {
            "name": "convert_init",
            "command": "convert_init",
            "ome_zarr_version": "0.5",
            "parameters": {
                "type": "object",
                "required": ["raw_path", "plate_name"],
                "properties": {"raw_path": {"type": "string"}, "plate_name": {"type": "string"}},
            },
            "outputs": {
                "plate": {
                    "promise": "exact",
                    "type": "plate",
                    "role": "plate",
                    "name": "{plate_name}",
                    "path": "{plate_name}.zarr",
                },
                "well": {"promise": "maybe", "type": "well", "role": "well"},
            },
            "other_outputs": False,
        }
    )
    outputs = predict_scan(scan_task, {"raw_path": "/raw", "plate_name": "plate"})
    assert outputs["plate"].path == "plate.zarr"
    assert set(outputs) == {"plate"}


@pytest.mark.parametrize("name", ["a//b", "a/./b", "a\nb", "a\x00b"])
def test_p6_a_filled_path_is_in_its_normal_form(name):
    """P6 of docs/bugs.md: the predictor refuses a path that is not in normal form."""
    answer = ask(parameters={"label_name": name})
    assert answer["type"] == "refusal" and "not a relative path" in answer["text"]


@pytest.mark.parametrize("name", [".", "./p", "p/", "p//q", "p/./q"])
def test_p6_the_path_of_a_scan_output_is_in_its_normal_form(name):
    scan_task = ScanTask.model_validate(
        {
            "name": "init",
            "command": "init",
            "ome_zarr_version": "0.5",
            "parameters": {
                "type": "object",
                "required": ["plate_name"],
                "properties": {"plate_name": {"type": "string"}},
            },
            "outputs": {
                "plate": {
                    "promise": "exact",
                    "type": "plate",
                    "role": "plate",
                    "name": "plate",
                    "path": "{plate_name}",
                }
            },
            "other_outputs": False,
        }
    )
    with pytest.raises(Refused, match="not a relative path"):
        predict_scan(scan_task, {"plate_name": name})
    assert predict_scan(scan_task, {"plate_name": "p/q.zarr"})["plate"].path == "p/q.zarr"


# The refusals of phase 1: P1 to P7 of docs/bugs.md ------------------------------

NUMBERED = {
    "type": "object",
    "required": ["label_name", "level"],
    "properties": {"label_name": {"type": "string"}, "level": {"type": "integer"}},
}


def numbered(level, **more):
    """A request whose output reads the integer parameter ``level``."""
    definition = copy.deepcopy(REQUEST["definition"]) | {"parameters": NUMBERED}
    definition["outputs"]["label"] |= {"name": "n_{level}", "path": "n_{level}.zarr"}
    return ask(definition=definition, parameters={"label_name": "nuclei", "level": level}, **more)


def refusal(answer):
    assert answer["type"] == "refusal", answer
    return answer["text"]


def test_p1_the_integer_2_and_2_0_give_one_path():
    whole, real = numbered(2), numbered(2.0)
    assert whole["outputs"]["label"]["path"] == "plate/A1/n_2.zarr"
    assert real["outputs"] == whole["outputs"] and real["job_hash"] == whole["job_hash"]
    assert numbered(-3)["outputs"]["label"]["name"] == "n_-3"


@pytest.mark.parametrize("value", [None, True, ["a"], {"a": 1}, 1.5])
def test_p5_a_value_that_is_no_text_and_no_integer_is_refused(value):
    text = refusal(numbered(value))
    assert text == "a template reads the parameter level, which is not a text or an integer"


@pytest.mark.parametrize("value", ["{image.name|upper}", "{{image.name}}", "a{b", "a}b", "{}"])
def test_p2_a_value_that_a_template_reads_is_a_template(value):
    text = refusal(ask(parameters={"label_name": value}))
    assert text == f"the value of the parameter label_name is not a template: {value!r}"


@pytest.mark.parametrize("value", [2**53, 2**60, -(2**53)])
def test_p3_a_parameter_with_no_canonical_form_is_a_refusal(value):
    assert refusal(numbered(value)).startswith("the parameters have no hash: ")
    # Also a parameter that no template reads: the hash of the job holds each one.
    answer = ask(parameters={"label_name": "nuclei", "threshold": value})
    assert refusal(answer).startswith("the parameters have no hash: ")


@pytest.mark.parametrize(
    "schema, readable",
    [
        ({"type": "object", "required": ["a"], "properties": {"a": "str"}}, []),
        ({"type": "object", "required": "abc", "properties": {"a": {"type": "string"}}}, []),
        ({"type": "object", "required": ["a", 3], "properties": {"a": {"type": "integer"}}}, ["a"]),
        ({"type": "object", "required": ["a"], "properties": ["a"]}, []),
        ({"type": "object", "required": ["a"]}, []),
    ],
)
def test_p4_a_part_of_the_schema_with_the_wrong_type_counts_as_absent(schema, readable):
    definition = copy.deepcopy(REQUEST["definition"]) | {"parameters": schema}
    definition["outputs"]["label"] |= {"name": "{image.name}", "path": "{image.name}_x.zarr"}
    answer = ask(definition=definition, parameters={"a": 1})
    assert answer["type"] == "prediction"
    assert answer["readable"] == ["image.name", "container.name", *readable]


def node(path, name="n", **more):
    return {
        "path": path,
        "type": "collection",
        "name": name,
        "role": "plate",
        "hash": "a" * 64,
    } | more


@pytest.mark.parametrize("path", ["/etc", "../x", "a/../b", "a//b", "./a", "a/", ""])
def test_p6_the_path_of_a_bound_node_is_a_relative_path(path):
    text = refusal(ask(secondary={"container": node(path)}))
    assert text == f"the path of the node of container is not a relative path: {path!r}"


def test_p6_two_exact_outputs_at_one_path():
    definition = copy.deepcopy(REQUEST["definition"])
    definition["outputs"]["copy"] = definition["outputs"]["label"] | {"role": "copy"}
    text = refusal(ask(definition=definition))
    assert text == "the output copy is at plate/A1/0_nuclei.zarr, the path of the output label"


def test_p6_an_output_at_the_path_of_a_node_of_the_job():
    definition = copy.deepcopy(REQUEST["definition"])
    definition["outputs"]["label"] |= {"name": "{image.name}", "path": "{image.name}.zarr"}
    text = refusal(ask(definition=definition))
    assert text == "the output label is at plate/A1/0.zarr, the path of image"
    # A bound node below the container, at the path of the output.
    definition = copy.deepcopy(REQUEST["definition"])
    definition["secondary"]["other"] = {"accepts": {"type": "collection"}, "optional": True}
    bound = {"other": node("plate/A1/0_nuclei.zarr")}
    text = refusal(ask(definition=definition, secondary=bound))
    assert text == "the output label is at plate/A1/0_nuclei.zarr, the path of other"


def with_tables(**argument):
    definition = copy.deepcopy(REQUEST["definition"])
    definition["secondary"]["tables"] = {"accepts": {"type": "collection"}} | argument
    return definition


def test_p7_a_binding_that_the_task_does_not_take():
    assert refusal(ask(secondary={"other": node("x")})) == "segment has no node argument other"
    two = {"container": [node("x"), node("y")]}
    assert refusal(ask(secondary=two)) == "container takes one node, and gets 2"
    many = with_tables(many=True)
    text = refusal(ask(definition=many, secondary={"tables": node("x")}))
    assert text == "tables takes a list of nodes, and gets one node"


def test_p7_a_required_node_argument_with_no_node():
    assert refusal(ask(definition=with_tables())) == "tables gets no node"
    assert refusal(ask(definition=with_tables(many=True))) == "tables gets no node"
    empty = ask(definition=with_tables(many=True), secondary={"tables": []})
    assert refusal(empty) == "tables gets no node"
    assert ask(definition=with_tables(optional=True))["secondary"]["tables"] is None
    assert refusal(ask(ancestors=[])) == "container gets no node"


def test_p7_a_list_of_nodes_has_one_order():
    nodes = [node("b", hash="b" * 64), node("a", hash="c" * 64), node("a", id="u/0", hash="d" * 64)]
    definition = with_tables(many=True)
    first = ask(definition=definition, secondary={"tables": nodes})
    second = ask(definition=definition, secondary={"tables": nodes[::-1]})
    assert first["job_hash"] == second["job_hash"]
    assert first["secondary"]["tables"] == [
        {"path": "a", "id": None},
        {"path": "a", "id": "u/0"},
        {"path": "b", "id": None},
    ]


def test_p5_and_p6_a_scan_task():
    scan = {
        "name": "scan",
        "command": "scan",
        "ome_zarr_version": "0.5",
        "parameters": {
            "type": "object",
            "required": ["plate_name", "count"],
            "properties": {"plate_name": {"type": "string"}, "count": {"type": "integer"}},
        },
        "outputs": {
            "plate": {
                "promise": "exact",
                "type": "plate",
                "role": "plate",
                "name": "{plate_name}",
                "path": "{plate_name}.zarr",
            },
            "second": {
                "promise": "exact",
                "type": "plate",
                "role": "plate",
                "name": "{plate_name}",
                "path": "{plate_name}.zarr",
            },
        },
        "other_outputs": False,
    }
    with pytest.raises(Refused, match=r"the output second is at p\.zarr, the path of another"):
        predict_scan(ScanTask.model_validate(scan), {"plate_name": "p", "count": 1})
    del scan["outputs"]["second"]
    task = ScanTask.model_validate(scan)
    # A parameter that no template reads can hold any value.
    assert predict_scan(task, {"plate_name": "p", "count": None})["plate"].path == "p.zarr"
    with pytest.raises(Refused, match="which is not a text or an integer"):
        predict_scan(task, {"plate_name": ["p"], "count": 1})
