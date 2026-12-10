"""A task library for Fractal v3, OME-Zarr 0.5. Nothing here binds: the contract of a
task is the command and the two documents, see docs/task.md.

With this library a task is a Python function. The node arguments and the parameters
are in the signature, and the function returns its new nodes::

    package = Package("my-tasks", "1.0.0", command="my-tasks")

    @package.task(
        primary={"name": "image", "accepts": {"type": "image"}, "writable": True},
        outputs={"label": {"promise": "exact", "type": "label", "role": "label",
                           "in": "image", "name": "{label_name}",
                           "path": "labels/{label_name}"}},
    )
    def segment(image: Node, label_name: str, threshold: float = 0.5):
        label = add_label(image, label_name, output="label")
        ...  # write the label at label.folder
        return [label]

``package.main`` is the command of every task: ``my-tasks segment <input> <output>``.

The limits of a parameter go in its type, and so in the schema of the task: the server
then refuses a value before the run. ``Field`` is the one of pydantic::

    def segment(image: Node, threshold: Annotated[float, Field(gt=0, lt=1)] = 0.5):
"""

import contextvars
import inspect
import json
import shutil
import sys
import traceback
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path

from fractal_disk import files
from fractal_disk.layout import Layout, layout_of
from fractal_spec.models.changeset.v0x import TaskOutput0x
from fractal_spec.models.task.common import Manifest, ScanTask, TaskDefinition
from pydantic import ConfigDict, Field, ValidationError, create_model

_KEEP = contextvars.ContextVar("keep", default=False)  # a scan task keeps a node that exists
# The layout of the version of the package whose task runs: the new nodes follow it.
_LAYOUT: contextvars.ContextVar[Layout | None] = contextvars.ContextVar("layout", default=None)


def _layout() -> Layout:
    """The layout of the task that runs; the one of 0.5 outside a task, as a
    package is by default."""
    return _LAYOUT.get() or layout_of("0.5", "task library")


_WARNINGS: contextvars.ContextVar[list[str] | None] = contextvars.ContextVar(
    "warnings", default=None
)


def warn(text: str) -> None:
    """Add a warning to the task output: a text for a user, from a task that did not
    fail (docs/changeset.md). Outside the function of a task it goes to the error
    output."""
    warnings = _WARNINGS.get()
    if warnings is None:
        print(f"warning: {text}", file=sys.stderr)
    else:
        warnings.append(str(text))


class ParametersNotValid(ValueError):
    """The values of the parameters do not follow the schema of the task."""


class NodeExists(Exception):
    """A list names the new node: another job created it. The task changes nothing."""


class OutputNotValid(ValueError):
    """What the function of a task returned is not the task output of its definition."""


@dataclass(frozen=True)
class Node:
    """A node of the task input."""

    path: str
    absolute_path: str
    dataset_folder: str
    id: str | None = None
    value: dict | None = None

    @property
    def folder(self) -> Path:
        return Path(self.absolute_path)

    @property
    def name(self) -> str:
        return (self.id or self.path).rsplit("/", 1)[-1]


NODE_FIELDS = tuple(Node.__dataclass_fields__)


@dataclass
class New:
    """A new node: where the task writes it, and its changeset."""

    path: str
    dataset_folder: str
    changeset: dict = field(repr=False)
    exists: bool = False  # a list names the node already: only for a scan task

    @property
    def folder(self) -> Path:
        return Path(self.dataset_folder) / self.path

    @property
    def absolute_path(self) -> str:
        return str(self.folder)


def _checked_name(name: str) -> None:
    """One part of the name of a new node is one name of a folder."""
    bad = not isinstance(name, str) or name in ("", ".", "..") or "/" in name or "\\" in name
    if bad or any(ord(letter) < 32 for letter in name):
        raise ValueError(f"{name!r} is not a name for a new node")


def _new(type, holder_role, parent, name, path, output, values=None, written=False) -> New:
    """Read the list before the task writes at the folder of a new node.

    A task creates nodes only. The one folder that this function removes is what a
    job that stopped left at the place of the new node: so the name is checked first,
    and the folder is in its normal form, inside its parent and, at the root, inside
    no node.

    ``written`` is for a label or a table that the task wrote already, inside a node
    that this call of the task created, with a library that also wrote the list of
    that node. The folder stays, and the name leaves the list: the apply lists it."""
    dataset = Path(parent.dataset_folder)
    layout = _layout()
    for part in name.split("/") if type == "add_well" and isinstance(name, str) else [name]:
        _checked_name(part)
    below = path != "." if parent.path == "." else path.startswith(f"{parent.path}/")
    if layout.safe(dataset, path) != path or not below:
        raise ValueError(f"{path} is not a folder for a new node inside {parent.path}")
    if holder_role == "dataset" and layout.node_above(dataset, path) is not None:
        raise ValueError(f"{path} is inside the node {layout.node_above(dataset, path)}")
    if written:
        role = {"add_label": "label", "add_table": "table"}.get(type)
        if role is None or not isinstance(parent, New) or parent.exists:
            raise ValueError(
                f"{path}: only a label or a table inside a new node of this task is "
                "a node that the task wrote before"
            )
        if not (dataset / path / "zarr.json").is_file():
            raise ValueError(f"{path} is not on disk: the task did not write it")
        layout.unlist_node(dataset, role, "", parent.path, path, name)
    listed = any(one == path for _, _, one in layout.listed_in(dataset, holder_role, parent.path))
    if listed and not _KEEP.get():
        raise NodeExists(f"a node exists at {path}")
    if not listed and not written and (dataset / path).exists():
        shutil.rmtree(dataset / path)  # a job that stopped in the middle left the data
    changeset = {
        "type": type,
        "output": output,
        "name": name,
        "path": path,
        "parent": {"path": parent.path},
        "values": values or {},
    }
    return New(path, parent.dataset_folder, changeset, exists=listed)


def add_plate(dataset: Node, name: str, path: str | None = None, *, output=None, values=None):
    return _new("add_plate", "dataset", dataset, name, path or f"{name}.zarr", output, values)


def add_well(plate, row: str, column: str, *, output=None, values=None) -> New:
    values = {"row": row, "column": column} | (values or {})
    _checked_name(row)
    _checked_name(column)
    name = f"{row}/{column}"
    return _new("add_well", "plate", plate, name, f"{plate.path}/{name}", output, values)


def add_image(parent, name: str, *, output=None, values=None) -> New:
    """An image in a well, or at the root of the dataset."""
    if parent.path == ".":
        return _new("add_image", "dataset", parent, name, f"{name}.zarr", output, values)
    return _new("add_image", "well", parent, name, f"{parent.path}/{name}", output, values)


def add_label(image, name: str, *, output=None, values=None, written=False) -> New:
    path = f"{image.path}/labels/{name}"
    return _new("add_label", "image", image, name, path, output, values, written)


def add_table(parent, name: str, *, output=None, values=None, written=False) -> New:
    """A table in a plate, a well or an image. Each one lists its tables in one way."""
    path = f"{parent.path}/tables/{name}"
    return _new("add_table", "image", parent, name, path, output, values, written)


def add_value(parent, key: str, value: dict, *, output: str, role: str, values=None) -> dict:
    """An auxiliary node: a value with no folder."""
    return {
        "type": "add_value",
        "output": output,
        "key": key,
        "parent": {"path": parent.path},
        "fractal": {"role": role, "values": values or {}},
        "value": value,
    }


@dataclass
class _Task:
    function: Callable
    definition: TaskDefinition | ScanTask
    parameters: type
    nodes: tuple[str, ...]


class Package:
    def __init__(self, name: str, version: str, command: str, ome_zarr_version: str = "0.5"):
        self.name, self.version, self.command = name, version, command
        self.ome_zarr_version = ome_zarr_version
        self.tasks: dict[str, _Task] = {}

    def _add(self, function, model, nodes: tuple[str, ...], **fields) -> Callable:
        parameters = {
            name: (
                parameter.annotation,
                ... if parameter.default is inspect.Parameter.empty else parameter.default,
            )
            for name, parameter in inspect.signature(function).parameters.items()
            if name not in nodes
        }
        # The fields come from the signature of the function: no type checker can
        # tell them from the options of ``create_model``.
        Parameters = create_model(  # pyright: ignore[reportCallIssue]
            f"{function.__name__}_parameters",
            __config__=ConfigDict(extra="forbid"),
            **parameters,  # pyright: ignore[reportArgumentType]
        )
        schema = Parameters.model_json_schema()
        schema.pop("title", None)
        definition = model.model_validate(
            {
                "name": function.__name__,
                "description": inspect.getdoc(function),
                "command": f"{self.command} {function.__name__}",
                "ome_zarr_version": self.ome_zarr_version,
                "parameters": schema,
                **{name: value for name, value in fields.items() if value is not None},
            }
        )
        self.tasks[function.__name__] = _Task(function, definition, Parameters, nodes)
        return function

    def task(
        self, *, primary: dict, secondary=None, outputs=None, other_outputs=False, resources=None
    ):
        """A task of a step. ``primary``, ``secondary`` and ``outputs`` are the parts of
        the task definition, see docs/task.md and docs/output.md."""
        nodes = (primary["name"], *(secondary or {}))
        return lambda function: self._add(
            function,
            TaskDefinition,
            nodes,
            primary=primary,
            secondary=secondary or {},
            outputs=outputs or {},
            other_outputs=other_outputs,
            resources=resources,
        )

    def scan_task(self, *, outputs=None, other_outputs=False, resources=None):
        """A scan task: the function takes ``dataset`` and the parameters."""
        return lambda function: self._add(
            function,
            ScanTask,
            ("dataset",),
            outputs=outputs or {},
            other_outputs=other_outputs,
            resources=resources,
        )

    def manifest(self) -> Manifest:
        definitions = [task.definition for task in self.tasks.values()]
        return Manifest(
            package=self.name,
            version=self.version,
            tasks=tuple(one for one in definitions if isinstance(one, TaskDefinition)),
            scan_tasks=tuple(one for one in definitions if isinstance(one, ScanTask)),
        )

    # The command ------------------------------------------------------------------

    def run(self, name: str, task_input: dict) -> dict:
        """Call the function of a task with a task input, and return the task output."""
        task = self.tasks[name]
        try:
            # The values are JSON, and the check is the one of the schema: a text is no
            # number and a boolean is no integer (T4).
            values = task.parameters.model_validate_json(
                json.dumps(task_input["parameters"]), strict=True
            )
        except ValidationError as error:
            reasons = [f"{'.'.join(map(str, one['loc']))}: {one['msg']}" for one in error.errors()]
            raise ParametersNotValid(f"the parameters of {name}: " + "; ".join(reasons)) from None
        arguments = {key: getattr(values, key) for key in task.parameters.model_fields}

        def node(document):
            if document is None:
                return None
            if isinstance(document, list):
                return [node(one) for one in document]
            # A field that this library does not know is a field of a later version
            # of the specification: the task goes on without it (T6).
            return Node(**{key: document[key] for key in NODE_FIELDS if key in document})

        definition = task.definition
        scan = isinstance(definition, ScanTask)
        if isinstance(definition, ScanTask):
            folder = task_input["dataset_folder"]
            arguments["dataset"] = Node(path=".", absolute_path=folder, dataset_folder=folder)
        else:
            arguments[task_input["primary"]["name"]] = node(task_input["primary"]["node"])
            for key in definition.secondary:
                arguments[key] = node(task_input.get("secondary", {}).get(key))
        layout = layout_of(self.ome_zarr_version, "task library")
        token, warnings = _KEEP.set(scan), _WARNINGS.set([])
        layout_token = _LAYOUT.set(layout)
        try:
            returned = task.function(**arguments) or []
            texts = _WARNINGS.get()
        finally:
            _KEEP.reset(token)
            _WARNINGS.reset(warnings)
            _LAYOUT.reset(layout_token)
        if isinstance(returned, New | dict):
            returned = [returned]
        changesets = [one.changeset if isinstance(one, New) else one for one in returned]
        dataset = task_input["dataset_folder"] if scan else arguments[task.nodes[0]].dataset_folder
        self._check(name, task.definition, changesets, Path(dataset), layout)
        output = TaskOutput0x.model_validate({"changesets": changesets, "warnings": texts})
        return json.loads(output.model_dump_json(by_alias=True))

    @staticmethod
    def _check(name: str, definition, changesets: list, dataset: Path, layout: Layout) -> None:
        """The checks of what a function returned, before the task output is written:
        the harness and the apply would refuse the same, later and with less to read."""
        counts: dict[str | None, int] = {}
        for changeset in changesets:
            if not isinstance(changeset, dict):
                raise OutputNotValid(f"{name} returned {changeset!r}, which is no new node")
            # Each path is the normal path of a node of the dataset, also in a
            # changeset that the function wrote as a dict (T5).
            parent = changeset.get("parent")
            paths = [
                changeset.get("path"),
                parent.get("path") if isinstance(parent, dict) else None,
            ]
            for path in paths:
                if path is None:
                    continue
                try:
                    safe = isinstance(path, str) and layout.safe(dataset, path) == path
                except ValueError:
                    safe = False
                if not safe:
                    raise OutputNotValid(
                        f"{name} returned the path {path!r}, which is no path of a node"
                    )
            output = changeset.get("output")
            counts[output] = counts.get(output, 0) + 1
        # An exact output has exactly one node, and each node has an output of the
        # definition, unless the task has other outputs (T3).
        for output, declared in definition.outputs.items():
            if declared.promise == "exact" and counts.get(output, 0) != 1:
                raise OutputNotValid(
                    f"{name} returned {counts.get(output, 0)} nodes for its exact output {output}"
                )
        if not definition.other_outputs:
            for output in counts:
                if output not in definition.outputs:
                    raise OutputNotValid(
                        f"{name} returned a node for {output!r}, which is no output"
                    )

    def main(self, argv: list[str] | None = None) -> None:
        """``<command> <task> <task input> <task output>``, or ``<command> manifest``."""
        argv = sys.argv[1:] if argv is None else argv
        if argv[:1] == ["manifest"]:
            print(self.manifest().model_dump_json(indent=2, by_alias=True, exclude_none=True))
            return
        name, input_file, output_file = argv[:3]
        try:
            output = self.run(name, json.loads(Path(input_file).read_text()))
            files.write_text(output_file, json.dumps(output))
        except Exception as error:
            # The command prints a short text of the error last (T9).
            traceback.print_exc()
            print(f"{type(error).__name__}: {error}", file=sys.stderr)
            sys.exit(1)


__all__ = [
    "Field",
    "New",
    "Node",
    "NodeExists",
    "OutputNotValid",
    "Package",
    "ParametersNotValid",
    "add_image",
    "add_label",
    "add_plate",
    "add_table",
    "add_value",
    "add_well",
    "warn",
]
