"""The predictor: what a job creates, before the job runs. See docs/output.md.

The engine, the server and a user interface use the same predictor, so they agree
on each name, each path and each hash. The predictor opens no file of a dataset
and reads no database.
"""

import posixpath
import re

from fractal_hash import SCHEME, HashError, node_hash, provenance_hash, scan_node_hash
from fractal_spec.models.changeset.common import JobProvenance, PrimaryHash
from fractal_spec.models.node.common import NodeRef
from fractal_spec.models.task.common import (
    TEMPLATE,
    KnownNode,
    PredictedNode,
    Prediction,
    PredictRefusal,
    PredictRequest,
    ScanTask,
    TaskDefinition,
)
from pydantic import JsonValue

NAME = re.compile(r"\{([A-Za-z_][A-Za-z0-9_]*(?:\.name)?)\}")


class Refused(Exception):
    """The predictor cannot predict the job. The text is the reason."""


def names_of(template: str) -> list[str]:
    """The names that a template reads, in order."""
    return NAME.findall(template)


def fill(template: str, values: dict[str, str], what: str) -> str:
    """The template with each name replaced by its value."""
    for name in names_of(template):
        if name not in values:
            raise Refused(f"the template of {what} reads {name}, and the step does not write it")
    return NAME.sub(lambda match: values[match.group(1)], template)


def required_parameters(schema: dict) -> list[str]:
    """The parameters that a template can read: required, a string or an integer. A
    part of the schema that has the wrong JSON type counts as absent, as in the check
    of a task definition (P4)."""
    properties, required = schema.get("properties"), schema.get("required")
    if not isinstance(properties, dict) or not isinstance(required, list):
        return []
    return [
        name
        for name in required
        if isinstance(name, str)
        and isinstance(properties.get(name), dict)
        and properties[name].get("type") in ("string", "integer")
    ]


def default_node(default, primary: KnownNode, ancestors: tuple[KnownNode, ...]) -> KnownNode | None:
    """The default node of a secondary node argument: one relation from the primary node.
    ``ancestors`` holds the nodes above the primary node, the nearest first."""
    if default is None:
        return None
    if hasattr(default, "same_as"):
        return primary
    if hasattr(default, "parent_of"):
        return ancestors[0] if ancestors else None
    return next((node for node in ancestors if node.role == default.role), None)


def secondary_nodes(request: PredictRequest) -> dict[str, KnownNode | tuple[KnownNode, ...] | None]:
    """Step 1: the node of each secondary node argument, bound or default. Raises
    ``Refused`` for a binding that the task definition does not take (docs/task.md)."""
    definition = request.definition
    for name in request.secondary.keys() - definition.secondary.keys():
        raise Refused(f"{definition.name} has no node argument {name}")
    nodes = {}
    for name, argument in definition.secondary.items():
        bound = request.secondary.get(name)
        if isinstance(bound, tuple) and not argument.many:
            raise Refused(f"{name} takes one node, and gets {len(bound)}")
        if isinstance(bound, KnownNode) and argument.many:
            raise Refused(f"{name} takes a list of nodes, and gets one node")
        if bound is None and not argument.many:
            bound = default_node(argument.default, request.primary.node, request.ancestors)
        if isinstance(bound, tuple):
            # The list has one order, so one set of nodes gives one hash of the job.
            bound = tuple(sorted(bound, key=lambda node: (node.path, node.id or "")))
        if not bound and not argument.optional:
            raise Refused(f"{name} gets no node")
        nodes[name] = bound
    return nodes


def readable_names(definition: TaskDefinition) -> list[str]:
    """The names that a template of the task can read."""
    names = [f"{definition.primary.name}.name"]
    names += [
        f"{name}.name"
        for name, argument in definition.secondary.items()
        if not argument.many and not argument.optional
    ]
    return names + required_parameters(definition.parameters)


def _text(value: JsonValue, name: str) -> str:
    """What a template writes for the value of a parameter: a text as it is, and an
    integer in one way, so that ``2`` and ``2.0`` are one path as they are one hash."""
    if isinstance(value, str):
        return value
    if isinstance(value, int) and not isinstance(value, bool):
        return str(value)
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    raise Refused(f"a template reads the parameter {name}, which is not a text or an integer")


def _relative(path: str) -> bool:
    """A relative path in its normal form, with no control character: one folder has
    one path. So no ``.``, no ``..``, no ``//``, no ``./`` and no ``/`` at the end."""
    normal = path == posixpath.normpath(path) and path != "."
    control = any(ord(letter) < 32 for letter in path)
    return bool(path) and not path.startswith("/") and normal and not control


def _checked(name: str, path: str | None, output: str) -> None:
    if not name:
        raise Refused(f"the name of the output {output} is empty")
    if path is None:
        return
    # A relative path below the node of ``in``.
    if ".." in path or not _relative(path):
        raise Refused(f"the path of the output {output} is not a relative path: {path!r}")


def _predict(request: PredictRequest) -> Prediction:
    definition = request.definition
    # 1. The node of each secondary node argument.
    secondary = secondary_nodes(request)
    by_name = {definition.primary.name: request.primary.node}
    by_name |= {name: node for name, node in secondary.items() if isinstance(node, KnownNode)}
    node_names = {f"{name}.name": node.name for name, node in by_name.items()}
    # The path of a node is the dataset or a relative path: a path of an output is
    # below it (P6).
    taken = {}
    for name, node in [(definition.primary.name, request.primary.node), *secondary.items()]:
        for one in node if isinstance(node, tuple) else [node]:
            if one is None:
                continue
            if one.path != "." and (".." in one.path.split("/") or not _relative(one.path)):
                raise Refused(
                    f"the path of the node of {name} is not a relative path: {one.path!r}"
                )
            if one.id is None:
                taken[one.path] = name

    # 2. Each value of a parameter that is a template: only a parameter that a
    #    template of an output reads, and it reads only names of nodes.
    exact = {n: o for n, o in definition.outputs.items() if o.promise == "exact"}
    read = {
        name.removesuffix(".name")
        for output in exact.values()
        for template in (output.name, output.path or "")
        for name in names_of(template)
        if not name.endswith(".name")
    }
    parameters = dict(request.parameters)
    for name in read:
        if name not in parameters:
            raise Refused(f"a template of an output reads {name}, and the step does not write it")
        if isinstance(parameters[name], str):
            # A value that a template reads is a template: no nesting, no filter and
            # no literal brace (P2).
            if not TEMPLATE.fullmatch(parameters[name]):
                raise Refused(
                    f"the value of the parameter {name} is not a template: {parameters[name]!r}"
                )
            parameters[name] = fill(parameters[name], node_names, f"the parameter {name}")
    values = node_names | {name: _text(parameters[name], name) for name in read}

    # 3. The name and the path of each exact output.
    filled = {}
    for name, output in exact.items():
        inside = by_name.get(output.in_)
        if inside is None:
            raise Refused(f"the output {name} goes inside {output.in_}, which has no node")
        node_name = fill(output.name, values, f"the output {name}")
        relative = None if output.path is None else fill(output.path, values, f"the output {name}")
        _checked(node_name, relative, name)
        path = None
        if relative is not None:
            path = relative if inside.path == "." else f"{inside.path}/{relative}"
            # One folder is one node: not a node of the job, and not two outputs.
            if path in taken:
                raise Refused(f"the output {name} is at {path}, the path of {taken[path]}")
            taken[path] = f"the output {name}"
        filled[name] = (output, node_name, path, NodeRef(path=inside.path, id=inside.id))

    # 4. The hash of the job: the hash of its provenance.
    hashes = {}
    for name, node in secondary.items():
        if isinstance(node, tuple):
            hashes[name] = tuple(one.hash for one in node)
        else:
            hashes[name] = None if node is None else node.hash
    provenance = JobProvenance(
        scheme=SCHEME,
        task=request.task,
        parameters=parameters,
        primary=PrimaryHash(name=definition.primary.name, node=request.primary.node.hash),
        secondary=hashes,
    )
    try:
        job_hash = provenance_hash(provenance)
    except HashError as error:
        raise Refused(f"the parameters have no hash: {error}") from None

    # 5. The hash of the node of each exact output. An exact output has no path key.
    outputs = {
        name: PredictedNode(
            type=output.type,
            role=output.role,
            name=node_name,
            path=path,
            parent=parent,
            hash=node_hash(job_hash, name, None),
        )
        for name, (output, node_name, path, parent) in filled.items()
    }

    def ref(node):
        if node is None:
            return None
        if isinstance(node, tuple):
            return tuple(NodeRef(path=one.path, id=one.id) for one in node)
        return NodeRef(path=node.path, id=node.id)

    return Prediction(
        type="prediction",
        parameters=parameters,
        secondary={name: ref(node) for name, node in secondary.items()},
        job_hash=job_hash,
        outputs=outputs,
        maybe=tuple(n for n, o in definition.outputs.items() if o.promise == "maybe"),
        readable=tuple(readable_names(definition)),
    )


def predict(request: PredictRequest) -> Prediction | PredictRefusal:
    """What the job of ``request`` creates, or the reason why the predictor cannot say."""
    try:
        return _predict(request)
    except Refused as reason:
        return PredictRefusal(type="refusal", text=str(reason))


def predict_scan(scan_task: ScanTask, parameters: dict[str, JsonValue]) -> dict[str, PredictedNode]:
    """The node of each exact output of a scan task that has a folder. A template of a
    scan task reads only parameters, and the path is relative to the dataset. Raises
    ``Refused``."""
    exact = {
        name: output
        for name, output in scan_task.outputs.items()
        if output.promise == "exact" and output.path is not None
    }
    read = {name for output in exact.values() for name in names_of(output.name + output.path)}
    values = {
        name: _text(parameters[name], name)
        for name in required_parameters(scan_task.parameters)
        if name in parameters and name in read
    }
    outputs: dict[str, PredictedNode] = {}
    for name, output in exact.items():
        node_name = fill(output.name, values, f"the output {name}")
        path = fill(output.path, values, f"the output {name}")
        _checked(node_name, path, name)
        if any(one.path == path for one in outputs.values()):
            raise Refused(f"the output {name} is at {path}, the path of another output")
        outputs[name] = PredictedNode(
            type=output.type,
            role=output.role,
            name=node_name,
            path=path,
            parent=NodeRef(path="."),
            hash=scan_node_hash(output.type, output.role, node_name, path),
        )
    return outputs
