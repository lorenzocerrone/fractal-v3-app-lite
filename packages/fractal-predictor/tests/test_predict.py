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
