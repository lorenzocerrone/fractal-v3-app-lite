"""``Package.run``: what the library checks before and after the function of a task.
T2 to T6 of docs/bugs.md. Every folder is below ``tmp_path``."""

import json
from pathlib import Path

import pytest
from fractal_disk import v05
from fractal_task_lib import (
    Node,
    OutputNotValid,
    Package,
    ParametersNotValid,
    add_label,
    warn,
)

IMAGE = "plate.zarr/A/1/0"
PRIMARY = {"name": "image", "accepts": {"type": "image"}, "writable": True}
LABEL = {
    "promise": "exact",
    "type": "label",
    "role": "label",
    "in": "image",
    "name": "{label_name}",
    "path": "labels/{label_name}",
}
package = Package("lib-tests", "1.0.0", command="lib-tests")


def group(folder: Path, attributes: dict) -> None:
    folder.mkdir(parents=True, exist_ok=True)
    document = {"zarr_format": 3, "node_type": "group", "attributes": attributes}
    (folder / "zarr.json").write_text(json.dumps(document))


@package.task(primary=PRIMARY, outputs={"label": LABEL})
def segment(image: Node, label_name: str, threshold: float = 0.5, min_size: int = 0):
    label = add_label(image, label_name, output="label")
    group(label.folder, {"ome": {"multiscales": [{}], "image-label": {}}})
    if threshold > 0.9:
        warn(f"the threshold {threshold} leaves few objects")
    return [label]


@package.task(primary=PRIMARY, outputs={"label": LABEL})
def returns(image: Node, label_name: str, what: str):
    """Returns what the parameter says, for the checks of the output."""
    label = {
        "type": "add_label",
        "output": "label",
        "name": label_name,
        "path": f"{image.path}/labels/{label_name}",
        "parent": {"path": image.path},
    }
    return {
        "nothing": None,
        "empty": [],
        "two": [label, label],
        "one": label,  # a single changeset, and not a list
        "other": [label, label | {"output": "more"}],
        "text": [label, "labels/x"],
        "absolute": [label | {"path": "/etc/x"}],
        "outside": [label | {"path": f"{image.path}/../../../../x"}],
        "parent": [label | {"parent": {"path": "../elsewhere"}}],
        "not_normal": [label | {"path": f"./{image.path}/labels/{label_name}"}],
    }[what]


MAYBE = {"promise": "maybe", "type": "label", "role": "label", "in": "image"}


@package.task(primary=PRIMARY, outputs={"label": MAYBE}, other_outputs=True)
def loose(image: Node, label_name: str, more: bool = False):
    if not more:
        return []
    label = add_label(image, label_name, output="extra")
    group(label.folder, {"ome": {"multiscales": [{}], "image-label": {}}})
    return [label]


@pytest.fixture
def task_input(tmp_path):
    """The task input of a job on one image of a plate with one well."""
    folder = tmp_path / "screen"
    v05.write_dataset_document(folder, "screen")
    group(folder / "plate.zarr", {"ome": {"plate": {"wells": [{"path": "A/1"}]}}})
    v05.list_node(folder, "plate", "dataset", ".", "plate.zarr", "plate")
    group(folder / "plate.zarr/A/1", {"ome": {"well": {"images": [{"path": "0"}]}}})
    group(folder / IMAGE, {"ome": {"multiscales": [{}]}})
    node = {"path": IMAGE, "absolute_path": str(folder / IMAGE), "dataset_folder": str(folder)}
    return {
        "primary": {"name": "image", "node": node},
        "secondary": {},
        "parameters": {"label_name": "nuclei"},
    }


def with_parameters(task_input, **parameters):
    return task_input | {"parameters": task_input["parameters"] | parameters}


def test_a_task_returns_its_new_node(task_input):
    output = package.run("segment", task_input)
    assert [(one["type"], one["path"]) for one in output["changesets"]] == [
        ("add_label", f"{IMAGE}/labels/nuclei")
    ]
    assert output["warnings"] == []


def test_t2_a_task_returns_a_warning(task_input, capsys):
    output = package.run("segment", with_parameters(task_input, threshold=0.95))
    assert output["warnings"] == ["the threshold 0.95 leaves few objects"]
    # The warnings of one call are not in the next one.
    again = with_parameters(task_input, label_name="cells")
    assert package.run("segment", again)["warnings"] == []
    # Outside a task, a warning is a line of the error output.
    warn("no task runs")
    assert capsys.readouterr().err == "warning: no task runs\n"


@pytest.mark.parametrize("what", ["nothing", "empty", "two"])
def test_t3_an_exact_output_has_exactly_one_node(task_input, what):
    count = 2 if what == "two" else 0
    with pytest.raises(OutputNotValid, match=f"returned {count} nodes for its exact output label"):
        package.run("returns", with_parameters(task_input, what=what))


def test_t3_a_node_for_an_output_that_the_task_does_not_declare(task_input):
    with pytest.raises(OutputNotValid, match="a node for 'more', which is no output"):
        package.run("returns", with_parameters(task_input, what="other"))
    with pytest.raises(OutputNotValid, match="which is no new node"):
        package.run("returns", with_parameters(task_input, what="text"))
    # A task with other outputs and no exact output can return nothing, or more.
    assert package.run("loose", task_input)["changesets"] == []
    more = package.run("loose", with_parameters(task_input, more=True))
    assert [one["output"] for one in more["changesets"]] == ["extra"]


def test_t7_a_single_new_node_is_a_list_of_one(task_input):
    output = package.run("returns", with_parameters(task_input, what="one"))
    assert len(output["changesets"]) == 1


@pytest.mark.parametrize(
    "parameters",
    [
        {"threshold": "0.3"},
        {"min_size": True},
        {"min_size": 1.5},
        {"min_size": "3"},
        {"label_name": 3},
        {"other": 1},
        {"label_name": None},
    ],
)
def test_t4_the_parameters_follow_the_schema(task_input, parameters):
    with pytest.raises(ParametersNotValid, match="the parameters of segment: "):
        package.run("segment", with_parameters(task_input, **parameters))
    assert not (Path(task_input["primary"]["node"]["absolute_path"]) / "labels").exists()


def test_t4_an_integer_is_a_number(task_input):
    output = package.run("segment", with_parameters(task_input, threshold=1, min_size=2))
    assert output["warnings"] == ["the threshold 1.0 leaves few objects"]


@pytest.mark.parametrize("what", ["absolute", "outside", "parent", "not_normal"])
def test_t5_a_changeset_as_a_dict_is_checked(task_input, what):
    with pytest.raises(OutputNotValid, match="which is no path of a node"):
        package.run("returns", with_parameters(task_input, what=what))


def test_t6_a_field_of_the_task_input_that_the_library_does_not_know(task_input):
    task_input["primary"]["node"]["later"] = {"a": 1}
    assert len(package.run("segment", task_input)["changesets"]) == 1


def test_the_command_writes_the_task_output_through_a_rename(task_input, tmp_path):
    files = tmp_path / "input.json", tmp_path / "output.json"
    files[0].write_text(json.dumps(task_input))
    package.main(["segment", *map(str, files)])
    assert json.loads(files[1].read_text())["changesets"][0]["name"] == "nuclei"
    assert sorted(one.name for one in tmp_path.iterdir()) == ["input.json", "output.json", "screen"]
    # A task that fails writes no task output, and prints a short text last.
    files[1].unlink()
    files[0].write_text(json.dumps(with_parameters(task_input, threshold="high")))
    with pytest.raises(SystemExit) as end:
        package.main(["segment", *map(str, files)])
    assert end.value.code == 1 and not files[1].exists()


def test_t9_a_scan_task_states_its_resources():
    other = Package("lib-resources", "1.0.0", command="lib-resources")

    @other.scan_task(resources={"cpus_per_task": 4, "mem": 8000})
    def scan(dataset: Node):
        return []

    definition = other.manifest().scan_tasks[0]
    assert definition.resources is not None and definition.resources.cpus_per_task == 4


def test_a_nested_model_is_a_parameter_with_the_check_of_the_schema():
    """A parameter can be a model of pydantic: the schema holds it in ``$defs``, and
    the values are checked as JSON, in the strict mode, at each depth."""
    from pydantic import BaseModel, ConfigDict

    class Channel(BaseModel):
        model_config = ConfigDict(extra="forbid")
        label: str
        index: int = 0

    other = Package("lib-nested", "1.0.0", command="lib-nested")
    seen = []

    @other.task(primary=PRIMARY)
    def read(image: Node, channel: Channel, more: list[Channel] | None = None):
        seen.append((channel, more))

    schema = other.manifest().tasks[0].parameters
    assert schema["properties"]["channel"] == {"$ref": "#/$defs/Channel"}
    assert schema["$defs"]["Channel"]["required"] == ["label"]
    node = {"path": IMAGE, "absolute_path": f"/data/{IMAGE}", "dataset_folder": "/data"}
    task_input = {"primary": {"name": "image", "node": node}}
    other.run("read", task_input | {"parameters": {"channel": {"label": "DAPI"}}})
    assert seen[-1] == (Channel(label="DAPI"), None)
    for bad in ({"label": "DAPI", "index": "1"}, {"label": "DAPI", "other": 1}, {"index": 1}, 3):
        with pytest.raises(ParametersNotValid, match="channel"):
            other.run("read", task_input | {"parameters": {"channel": bad}})
    with pytest.raises(ParametersNotValid, match=r"more\.0\.label"):
        other.run(
            "read",
            task_input | {"parameters": {"channel": {"label": "a"}, "more": [{"label": 1}]}},
        )
