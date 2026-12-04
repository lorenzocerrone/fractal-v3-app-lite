"""The dataset on disk, OME-Zarr 0.5: the documents and the lists.

0.5 lists each role in its own way, so each function has one rule for each role.
The list of rules is closed. See docs/node.md, docs/apply.md and docs/delete.md.

- The dataset: ``fractal_dataset.json`` lists the nodes at the root.
- A node with a folder: ``<folder>/zarr.json``. The OME-Zarr metadata is under
  ``attributes.ome``, and the Fractal block is beside it, under ``attributes.fractal``.
"""

import json
import os
import posixpath
import shutil
from collections.abc import Iterator
from pathlib import Path

DATASET_DOCUMENT = "fractal_dataset.json"
ROLE_OF = {
    "add_plate": "plate",
    "add_well": "well",
    "add_image": "image",
    "add_label": "label",
    "add_table": "table",
}
HOLDS = {  # the roles that a node of a role can hold
    "dataset": ("plate", "image"),
    "plate": ("well", "table"),
    "well": ("image", "table"),
    "image": ("label", "table"),
}


def safe(dataset: Path, path: str) -> str:
    """The normal form of a path of a node: relative to the dataset and inside it, or
    an error. Each reader and each writer of the disk side uses the path that this
    function returns, so one folder has one path.

    The folder ``fractal`` is no node, in any case of its letters: a file system can
    ignore the case. A symbolic link that takes the path out of the dataset, or into
    the folder ``fractal``, is refused. The dataset is ``.``.
    """
    refused = ValueError(f"{path} is not the path of a node of the dataset")
    clean = posixpath.normpath(path)
    if "\x00" in path or clean.startswith(("/", "..")):
        raise refused
    if clean.split("/")[0].casefold() == "fractal":
        raise refused
    root = Path(dataset).resolve()
    real = (root / clean).resolve()
    if clean != "." and (real == root or root not in real.parents):
        raise refused
    below = real.relative_to(root).parts
    if below and below[0].casefold() == "fractal":
        raise refused
    return clean


def node_above(dataset: Path, path: str) -> str | None:
    """The nearest folder above ``path`` that holds the document of a node, or None."""
    above = posixpath.dirname(safe(dataset, path))
    while above:
        document = _read(dataset / above / "zarr.json") or {}
        if is_node_document(document.get("attributes") or {}):
            return above
        above = posixpath.dirname(above)
    return None


def _read(file: Path) -> dict | None:
    try:
        return json.loads(file.read_text())
    except (OSError, json.JSONDecodeError):
        return None


def _write(file: Path, document: dict) -> None:
    """Write the file, and put it in place in one rename."""
    file.parent.mkdir(parents=True, exist_ok=True)
    temporary = file.with_name(file.name + ".tmp")
    temporary.write_text(json.dumps(document, indent=2) + "\n")
    temporary.replace(file)


def _group(file: Path, attributes: dict) -> dict:
    """The document of a group, or a new group with ``attributes``."""
    return _read(file) or {"zarr_format": 3, "node_type": "group", "attributes": attributes}


# The documents ------------------------------------------------------------------


def read_dataset_document(dataset: Path) -> dict | None:
    return _read(dataset / DATASET_DOCUMENT)


def write_dataset_document(dataset: Path, name: str) -> None:
    """The document of a new dataset, with no node."""
    block = {"type": "collection", "name": name, "ome_zarr_version": "0.5", "nodes": []}
    _write(dataset / DATASET_DOCUMENT, {"fractal": block})


def read_attributes(dataset: Path, path: str) -> dict | None:
    """The attributes of the group of a node, or None when the node is not on disk."""
    document = _read(dataset / safe(dataset, path) / "zarr.json")
    return None if document is None else document.get("attributes") or {}


def read_block(dataset: Path, path: str) -> dict | None:
    """The Fractal block of a node, or None."""
    return (read_attributes(dataset, path) or {}).get("fractal")


def write_block(dataset: Path, path: str, block: dict | None) -> None:
    """Write the Fractal block of a node, or remove it with None."""
    file = dataset / safe(dataset, path) / "zarr.json"
    document = json.loads(file.read_text())
    attributes = document.setdefault("attributes", {})
    if block is None:
        attributes.pop("fractal", None)
    else:
        attributes["fractal"] = block
    _write(file, document)


def remove_folder(dataset: Path, path: str) -> None:
    clean = safe(dataset, path)
    if clean == ".":
        raise ValueError("the dataset is not a node to remove")
    shutil.rmtree(dataset / clean, ignore_errors=True)


# The rules of the apply ---------------------------------------------------------


def check_rule(dataset: Path, role: str, parent_role: str, parent: str, path: str, name: str):
    """The rule of one role: where the node goes, its folder, and what its document
    has under ``ome``. Returns the reason when the node breaks the rule, or None."""
    if role not in HOLDS.get(parent_role, ()):
        return f"a {role} does not go inside a {parent_role}"
    folder = {
        "well": f"{parent}/{name}",
        "label": f"{parent}/labels/{name}",
        "table": f"{parent}/tables/{name}",
    }.get(role)
    if role == "image" and parent_role == "well":
        folder = f"{parent}/{name}"
    if folder is not None and path != folder:
        return f"the folder of the {role} {name} is {folder}, not {path}"
    if role == "well" and len(name.split("/")) != 2:
        return f"the name of a well is <row>/<column>, not {name}"
    if parent_role == "dataset":
        # Free, and inside no node. ``safe`` refuses the folder ``fractal``.
        if safe(dataset, path) == ".":
            return f"{path} is not a folder for a {role}"
        above = node_above(dataset, path)
        if above is not None:
            return f"{path} is inside the node {above}"
    attributes = read_attributes(dataset, path)
    if attributes is None:
        return f"{path} has no document"
    ome = attributes.get("ome") or {}
    if role == "plate" and "plate" not in ome:
        return f"the document of {path} has no plate"
    if role == "well" and "well" not in ome:
        return f"the document of {path} has no well"
    if role == "image" and ("multiscales" not in ome or "image-label" in ome):
        return f"the document of {path} is not an image"
    if role == "label" and "image-label" not in ome:
        return f"the document of {path} has no image-label"
    return None


def _edit(dataset: Path, path: str, key: str, change) -> None:
    """Change ``attributes.ome.<key>`` of the document of a node."""
    file = dataset / safe(dataset, path) / "zarr.json"
    document = json.loads(file.read_text())
    ome = document.setdefault("attributes", {}).setdefault("ome", {"version": "0.5"})
    before = json.dumps(ome.get(key), sort_keys=True)
    ome[key] = change(ome.get(key) or {})
    if json.dumps(ome[key], sort_keys=True) != before:
        _write(file, document)


def _edit_names(dataset: Path, folder: str, role: str, change) -> None:
    """Change the list of names of the group ``<node>/labels`` or ``<node>/tables``."""
    file = dataset / safe(dataset, folder) / "zarr.json"
    if role == "label":
        group = _group(file, {"ome": {"version": "0.5", "labels": []}})
        names = group["attributes"].setdefault("ome", {"version": "0.5"}).setdefault("labels", [])
    else:
        group = _group(file, {"tables": []})
        names = group["attributes"].setdefault("tables", [])
    before = list(names)
    change(names)
    if names != before or not file.exists():
        _write(file, group)


def list_node(
    dataset: Path,
    role: str,
    parent_role: str,
    parent: str,
    path: str,
    name: str,
    values: dict | None = None,
) -> None:
    """Write the node in the list of the node that holds it. Writes nothing when the
    list names the node already."""
    values = values or {}
    if parent_role == "dataset":
        document = read_dataset_document(dataset)
        nodes = document["fractal"]["nodes"]
        if not any(entry["path"]["href"] == path for entry in nodes):
            href = {"type": "zarr", "format": "relative", "href": path}
            nodes.append({"type": role, "name": name, "path": href})
            _write(dataset / DATASET_DOCUMENT, document)
    elif role == "well":
        row, column = name.split("/")

        def add_well(plate: dict) -> dict:
            rows, columns = plate.setdefault("rows", []), plate.setdefault("columns", [])
            for names, one in ((rows, row), (columns, column)):
                if not any(entry["name"] == one for entry in names):
                    names.append({"name": one})
            wells = plate.setdefault("wells", [])
            if not any(well["path"] == name for well in wells):
                wells.append(
                    {
                        "path": name,
                        "rowIndex": [entry["name"] for entry in rows].index(row),
                        "columnIndex": [entry["name"] for entry in columns].index(column),
                    }
                )
            return plate

        _edit(dataset, parent, "plate", add_well)
    elif role == "image":
        acquisition = values.get("acquisition")

        def add_image(well: dict) -> dict:
            images = well.setdefault("images", [])
            if not any(image["path"] == name for image in images):
                entry = {"path": name}
                if acquisition is not None:
                    entry["acquisition"] = acquisition
                images.append(entry)
            return well

        _edit(dataset, parent, "well", add_image)
        if acquisition is not None:

            def add_acquisition(plate: dict) -> dict:
                acquisitions = plate.setdefault("acquisitions", [])
                if not any(entry.get("id") == acquisition for entry in acquisitions):
                    acquisitions.append({"id": acquisition})
                return plate

            _edit(dataset, posixpath.dirname(posixpath.dirname(parent)), "plate", add_acquisition)
    else:
        folder = f"{parent}/{'labels' if role == 'label' else 'tables'}"
        _edit_names(dataset, folder, role, lambda names: name in names or names.append(name))


def unlist_node(
    dataset: Path, role: str, parent_role: str, parent: str, path: str, name: str
) -> None:
    """Remove the node from the list where ``list_node`` wrote it. The rows, the
    columns and the acquisitions of a plate stay as they are."""
    if parent_role == "dataset":
        document = read_dataset_document(dataset)
        if document is None:
            return
        nodes = document["fractal"]["nodes"]
        kept = [entry for entry in nodes if entry["path"]["href"] != path]
        if len(kept) != len(nodes):
            document["fractal"]["nodes"] = kept
            _write(dataset / DATASET_DOCUMENT, document)
        return
    if role in ("label", "table"):
        folder = f"{parent}/{'labels' if role == 'label' else 'tables'}"
        if (dataset / safe(dataset, folder) / "zarr.json").exists():
            _edit_names(dataset, folder, role, lambda names: name in names and names.remove(name))
        return
    if not (dataset / safe(dataset, parent) / "zarr.json").exists():
        return
    key, listed = ("plate", "wells") if role == "well" else ("well", "images")

    def remove(holder: dict) -> dict:
        if listed in holder:
            holder[listed] = [entry for entry in holder[listed] if entry["path"] != name]
        return holder

    _edit(dataset, parent, key, remove)


def unlist_path(dataset: Path, path: str) -> None:
    """Remove a path from every list that can name it. For a node with no ledger entry."""
    parent, name = posixpath.split(path)
    unlist_node(dataset, "plate", "dataset", ".", path, name)
    if posixpath.basename(parent) in ("labels", "tables"):
        role = "label" if posixpath.basename(parent) == "labels" else "table"
        unlist_node(dataset, role, "", posixpath.dirname(parent), path, name)
    elif parent:
        unlist_node(dataset, "image", "well", parent, path, name)
        above = posixpath.dirname(parent)
        if above:
            well = f"{posixpath.basename(parent)}/{name}"
            unlist_node(dataset, "well", "plate", above, path, well)


# What the sync reads ------------------------------------------------------------


def listed_in(dataset: Path, role: str, path: str) -> Iterator[tuple[str, str, str]]:
    """The nodes that a node lists: the role, the name and the path of each one."""
    if role == "dataset":
        document = read_dataset_document(dataset) or {"fractal": {"nodes": []}}
        for entry in document["fractal"]["nodes"]:
            yield entry["type"], entry["name"], posixpath.normpath(entry["path"]["href"])
        return
    ome = (read_attributes(dataset, path) or {}).get("ome") or {}
    if role == "plate":
        for well in (ome.get("plate") or {}).get("wells", []):
            yield "well", well["path"], f"{path}/{well['path']}"
    if role == "well":
        for image in (ome.get("well") or {}).get("images", []):
            yield "image", image["path"], f"{path}/{image['path']}"
    if role == "image":
        labels = (read_attributes(dataset, f"{path}/labels") or {}).get("ome") or {}
        for name in labels.get("labels", []):
            yield "label", name, f"{path}/labels/{name}"
    if role in ("plate", "well", "image"):
        for name in (read_attributes(dataset, f"{path}/tables") or {}).get("tables", []):
            yield "table", name, f"{path}/tables/{name}"


def is_node_document(attributes: dict) -> bool:
    """A group that is a node, and not a list group or an array."""
    ome = attributes.get("ome") or {}
    return "fractal" in attributes or any(
        key in ome for key in ("plate", "well", "multiscales", "image-label")
    )


def unlisted(dataset: Path, listed: set[str]) -> list[str]:
    """The folders that hold a document of a node and that no list names. The search
    does not go inside such a folder, and not inside an array."""
    found = []
    for folder, folders, files in os.walk(dataset):
        path = Path(folder).relative_to(dataset).as_posix()
        if path == ".":
            folders[:] = [name for name in folders if name != "fractal"]
            continue
        if "zarr.json" not in files:
            continue
        document = _read(Path(folder) / "zarr.json") or {}
        if document.get("node_type") == "array":
            folders[:] = []
        elif path not in listed and is_node_document(document.get("attributes") or {}):
            found.append(path)
            folders[:] = []
    return sorted(found)
