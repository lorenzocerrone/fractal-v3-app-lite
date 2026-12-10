"""The dataset on disk, OME-Zarr 0.5: the documents and the lists.

The layout of 0.5, behind the interface ``Layout`` of ``layout.py``: the disk side
calls it through ``layout_of``, and never by its name.

0.5 lists each role in its own way, so each function has one rule for each role.
The list of rules is closed. See docs/node.md, docs/apply.md and docs/delete.md.

- The dataset: ``fractal_dataset.json`` lists the nodes at the root.
- A node with a folder: ``<folder>/zarr.json``. The OME-Zarr metadata is under
  ``attributes.ome``, and the Fractal block is beside it, under ``attributes.fractal``.
"""

import contextlib
import json
import os
import posixpath
import shutil
import stat
import unicodedata
from collections.abc import Iterator
from pathlib import Path

from fractal_disk import files

VERSION: str = "0.5"
DATASET_DOCUMENT: str = "fractal_dataset.json"
ROLE_OF: dict[str, str] = {
    "add_plate": "plate",
    "add_well": "well",
    "add_image": "image",
    "add_label": "label",
    "add_table": "table",
}
HOLDS: dict[str, tuple[str, ...]] = {  # the roles that a node of a role can hold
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
    ignore the case. No part of the path is a symbolic link: a link takes the path
    out of the dataset, or gives a folder of the dataset a second path. A part that
    is on disk has the spelling of the disk: on a file system that ignores the case,
    ``PLATE.zarr`` is no second path of ``plate.zarr``. The dataset is ``.``.
    """
    refused = f"{path} is not the path of a node of the dataset"
    clean = posixpath.normpath(path)
    if "\x00" in path or clean.startswith(("/", "..")):
        raise ValueError(refused)
    parts = [] if clean == "." else clean.split("/")
    if parts and parts[0].casefold() == "fractal":
        raise ValueError(refused)
    at = os.fspath(dataset)
    for part in parts:
        below = os.path.join(at, part)
        try:
            is_link = stat.S_ISLNK(os.lstat(below).st_mode)
        except (FileNotFoundError, NotADirectoryError):
            break  # nothing is on disk from here on
        except OSError as error:
            raise ValueError(f"{refused}: {error}") from None
        if is_link:
            raise ValueError(f"{refused}: {part} is a symbolic link")
        if not _spelled(at, part):
            raise ValueError(f"{refused}: the folder on disk has another spelling of {part}")
        at = below
    return clean


_NAMES: dict[str, set[str]] = {}  # the names in a folder, in the two Unicode forms


def _spelled(folder: str, name: str) -> bool:
    """True when the folder holds ``name`` with this spelling. The names of a folder
    are read one time for each process, and again before a refusal: a process of the
    disk side is short, and another process can add a name."""
    for read_again in (False, True):
        if read_again or folder not in _NAMES:
            try:
                names = os.listdir(folder)
            except OSError:
                return False
            _NAMES[folder] = set(names) | {_nfc(one) for one in names}
        if name in _NAMES[folder] or _nfc(name) in _NAMES[folder]:
            return True
    return False


def _nfc(name: str) -> str:
    """One form for the two Unicode forms of a name: some file systems store a name
    in another form than the one they receive."""
    return unicodedata.normalize("NFC", name)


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
    """The JSON document of a file for a reader, or None. An apply can replace the
    document of a list while a task reads it, and the read can then fail with an error
    of the file system: the reader reads the document again (docs/task.md)."""
    for _attempt in range(2):
        try:
            return json.loads(file.read_text())
        except FileNotFoundError:
            return None
        except (OSError, json.JSONDecodeError):
            continue
    return None


def _write(file: Path, document: dict) -> None:
    """Write the file, and put it in place in one rename."""
    files.write_text(file, json.dumps(document, indent=2) + "\n", sync=False)


def _document(file: Path) -> dict | None:
    """The JSON document of a file, or None when the file does not exist. A file that
    exists and is no JSON document is an error: no writer takes it for an absent
    document and writes a new one over it."""
    try:
        text = file.read_text()
    except (FileNotFoundError, NotADirectoryError):
        return None
    except (OSError, UnicodeDecodeError) as error:
        raise ValueError(f"{file} cannot be read: {error}") from None
    try:
        document = json.loads(text)
    except json.JSONDecodeError:
        document = None
    if not isinstance(document, dict):
        raise ValueError(f"{file} is not a JSON document")
    return document


def _names(dataset: Path, folder: str, role: str) -> tuple[Path, dict, list]:
    """The file, the document and the list of names of the group ``<node>/labels`` or
    ``<node>/tables``. A new group when the file does not exist, and an error when
    the document or its list cannot be read."""
    file = dataset / safe(dataset, folder) / "zarr.json"
    group = _document(file) or {"zarr_format": 3, "node_type": "group"}
    attributes = group.setdefault("attributes", {})
    if role == "label" and isinstance(attributes, dict):
        attributes = attributes.setdefault("ome", {"version": "0.5"})
    key = "labels" if role == "label" else "tables"
    names = attributes.setdefault(key, []) if isinstance(attributes, dict) else None
    if not isinstance(names, list):
        raise ValueError(f"{file} holds no list of {key}")
    return file, group, names


def list_problem(dataset: Path, role: str, parent_role: str, parent: str) -> str | None:
    """Why the list that names a new node of ``role`` cannot be read, or None. The
    apply asks before its first write: it changes no list that it cannot read."""
    try:
        if parent_role == "dataset":
            file = dataset / DATASET_DOCUMENT
            block = (_document(file) or {}).get("fractal")
            if not isinstance(block, dict) or not isinstance(block.get("nodes"), list):
                return f"{file} holds no list of nodes"
            for entry in block["nodes"]:
                path = entry.get("path") if isinstance(entry, dict) else None
                if not isinstance(path, dict) or not isinstance(path.get("href"), str):
                    return f"{file} holds an entry that names no path"
        elif role in ("label", "table"):
            _names(dataset, f"{parent}/{'labels' if role == 'label' else 'tables'}", role)
        else:
            file = dataset / safe(dataset, parent) / "zarr.json"
            document = _document(file)
            if document is None:
                return f"{parent} has no document"
            # The lists that ``list_node`` reads: each entry holds its key.
            attributes = document.get("attributes", {})
            ome = attributes.get("ome", {}) if isinstance(attributes, dict) else None
            holder = (
                ome.get("plate" if role == "well" else "well", {})
                if isinstance(ome, dict)
                else None
            )
            if not isinstance(holder, dict):
                return f"{file} holds no list of its nodes"
            keys = {"rows": "name", "columns": "name", "wells": "path", "images": "path"}
            for name, key in keys.items():
                entries = holder.get(name, [])
                if not isinstance(entries, list) or not all(
                    isinstance(entry, dict) and isinstance(entry.get(key), str) for entry in entries
                ):
                    return f"{file} holds a list of {name} that is not valid"
    except ValueError as error:
        return str(error)
    return None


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


def check_rule(
    dataset: Path, role: str, parent_role: str, parent: str, path: str, name: str
) -> str | None:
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
    problem = list_problem(dataset, role, parent_role, parent)
    if problem is not None:
        return problem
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


def _edit(dataset: Path, path: str, key: str, change, create: bool = True) -> None:
    """Change ``attributes.ome.<key>`` of the document of a node. Without ``create``,
    a document with no such key stays as it is: a change that removes a name adds
    nothing to a document that is not the holder of a list (S4)."""
    file = dataset / safe(dataset, path) / "zarr.json"
    document = json.loads(file.read_text())
    if not create and not isinstance(
        ((document.get("attributes") or {}).get("ome") or {}).get(key), dict
    ):
        return
    ome = document.setdefault("attributes", {}).setdefault("ome", {"version": "0.5"})
    before = json.dumps(ome.get(key), sort_keys=True)
    ome[key] = change(ome.get(key) or {})
    if json.dumps(ome[key], sort_keys=True) != before:
        _write(file, document)


def _edit_names(dataset: Path, folder: str, role: str, change) -> None:
    """Change the list of names of the group ``<node>/labels`` or ``<node>/tables``."""
    file, group, names = _names(dataset, folder, role)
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
        if document is None:
            raise ValueError("the dataset has no document of the dataset")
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

        # The plate first (docs/apply.md): the well never names an acquisition that the
        # plate lacks.
        if acquisition is not None:

            def add_acquisition(plate: dict) -> dict:
                acquisitions = plate.setdefault("acquisitions", [])
                if not any(entry.get("id") == acquisition for entry in acquisitions):
                    acquisitions.append({"id": acquisition})
                return plate

            _edit(dataset, posixpath.dirname(posixpath.dirname(parent)), "plate", add_acquisition)
        _edit(dataset, parent, "well", add_image)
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
            # A list that cannot be read names nothing, and stays as it is.
            with contextlib.suppress(ValueError):
                _edit_names(
                    dataset, folder, role, lambda names: name in names and names.remove(name)
                )
        return
    if not (dataset / safe(dataset, parent) / "zarr.json").exists():
        return
    key, listed = ("plate", "wells") if role == "well" else ("well", "images")

    def remove(holder: dict) -> dict:
        if listed in holder:
            holder[listed] = [entry for entry in holder[listed] if entry["path"] != name]
        return holder

    _edit(dataset, parent, key, remove, create=False)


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
        # The folder of a row of a plate: the plate lists each well inside it (S8).
        if (dataset / safe(dataset, parent) / "zarr.json").exists():

            def remove_row(plate: dict) -> dict:
                if isinstance(plate.get("wells"), list):
                    plate["wells"] = [
                        well
                        for well in plate["wells"]
                        if not str(well.get("path", "")).startswith(f"{name}/")
                    ]
                return plate

            _edit(dataset, parent, "plate", remove_row, create=False)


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
        for name in (_list_group(dataset, f"{path}/labels").get("ome") or {}).get("labels", []):
            yield "label", name, f"{path}/labels/{name}"
    if role in ("plate", "well", "image"):
        for name in _list_group(dataset, f"{path}/tables").get("tables", []):
            yield "table", name, f"{path}/tables/{name}"


LISTED_BY: dict[str, str] = {"plate": "dataset", "well": "plate", "image": "well", "label": "image"}


def is_listed(dataset: Path, role: str, parent: str, path: str) -> bool:
    """True when the list of the node at ``parent`` names the node of ``role`` at
    ``path``. Raises ``ValueError`` for a list that cannot be read."""
    # A table goes inside a plate, a well or an image: each one lists it in one way.
    holder = LISTED_BY.get(role, "image")
    try:
        return any(
            (one, where) == (role, path) for one, _, where in listed_in(dataset, holder, parent)
        )
    except (KeyError, TypeError, AttributeError):
        raise ValueError(f"the list of {parent} that names its nodes is not valid") from None


def _list_group(dataset: Path, folder: str) -> dict:
    """The attributes of the group ``<node>/labels`` or ``<node>/tables``. A group
    that is absent, or at a path that is not safe, lists nothing."""
    try:
        return read_attributes(dataset, folder) or {}
    except ValueError:
        return {}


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
    for folder, folders, names in os.walk(dataset):
        path = Path(folder).relative_to(dataset).as_posix()
        if path == ".":
            folders[:] = [name for name in folders if name != "fractal"]
            continue
        if "zarr.json" not in names:
            continue
        document = _read(Path(folder) / "zarr.json") or {}
        if document.get("node_type") == "array":
            folders[:] = []
        elif path not in listed and is_node_document(document.get("attributes") or {}):
            found.append(path)
            folders[:] = []
    return sorted(found)
