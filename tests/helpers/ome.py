"""A check of the OME-Zarr of a dataset by a library that is not of this repository:
ngio opens each plate, well, image, label and table, and its models (the ones of
``ome-zarr-models``) refuse a document that does not follow OME-Zarr 0.5."""

import json
from pathlib import Path

import ngio
from ngio.tables import open_table


def _attributes(folder: Path) -> dict:
    return json.loads((folder / "zarr.json").read_text()).get("attributes") or {}


def kind(folder: Path) -> str | None:
    """What the group at a folder is, by its own document."""
    try:
        document = json.loads((folder / "zarr.json").read_text())
    except (OSError, ValueError):
        return None
    attributes = document.get("attributes") or {}
    ome = attributes.get("ome") or {}
    for key, name in (("plate", "plate"), ("well", "well"), ("image-label", "label")):
        if key in ome:
            return name
    if "multiscales" in ome:
        return "image"
    if folder.parent.name == "tables" and document.get("node_type") == "group":
        return "table"
    return None


def open_each_node(dataset: Path) -> dict[str, list[str]]:
    """Open each node of the dataset with ngio, and read what each list names. Returns
    the paths of the nodes by their kind. Raises the error of ngio for a node that is
    not valid, and ``AssertionError`` for a list that names what is not on disk."""
    found: dict[str, list[str]] = {}
    for file in sorted(dataset.rglob("zarr.json")):
        folder = file.parent
        what = kind(folder)
        if what is None:
            continue
        path = folder.relative_to(dataset).as_posix()
        found.setdefault(what, []).append(path)
        if what == "plate":
            plate = ngio.open_ome_zarr_plate(folder, mode="r")
            for well in plate.wells_paths():
                assert kind(folder / well) == "well", f"{path} lists {well}, which is no well"
            for image in plate.images_paths(max_workers=1):
                assert kind(folder / image) == "image", f"{path} lists {image}, which is no image"
        elif what == "well":
            well = ngio.open_ome_zarr_well(folder, mode="r")
            for image in well.paths():
                assert kind(folder / image) == "image", f"{path} lists {image}, which is no image"
        elif what == "image":
            container = ngio.open_ome_zarr_container(folder, mode="r", validate_arrays=True)
            for name in container.list_labels():
                assert kind(folder / "labels" / name) == "label", f"{path} lists the label {name}"
                container.get_label(name)
            for name in container.list_tables():
                assert kind(folder / "tables" / name) == "table", f"{path} lists the table {name}"
        elif what == "label":
            ngio.open_label(folder, mode="r")
        elif what == "table" and "table_version" in _attributes(folder):
            # A table of the specification of the Fractal tables. OME-Zarr has no
            # table: any other group in ``tables`` is a table that ngio cannot read,
            # as the ones of the example tasks.
            open_table(folder, mode="r").dataframe  # noqa: B018  reads the data
    return found
