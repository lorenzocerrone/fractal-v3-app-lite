"""The tasks. Each one follows the contract of docs/task.md: it creates new nodes only,
and returns one changeset for each new node."""

import re
from datetime import UTC, datetime
from pathlib import Path
from typing import Annotated, Any

import numpy as np
import zarr
from fractal_task_lib import (
    Field,
    Node,
    Package,
    add_image,
    add_label,
    add_plate,
    add_table,
    add_value,
    add_well,
)

package = Package("example-tasks", "1.0.0", command="example-tasks")

RAW_FILE = re.compile(r"^([A-Z]+)(\d+)_f(\d+)\.npy$")
AXES = [
    {"name": "y", "type": "space", "unit": "micrometer"},
    {"name": "x", "type": "space", "unit": "micrometer"},
]


def _multiscales(name: str, levels: int) -> list[dict]:
    datasets = [
        {
            "path": str(level),
            "coordinateTransformations": [{"type": "scale", "scale": [0.65 * 2**level] * 2}],
        }
        for level in range(levels)
    ]
    return [{"name": name, "axes": AXES, "datasets": datasets}]


def _write_pyramid(
    folder: Path, name: str, data: np.ndarray, extra: dict | None = None, shards: bool = False
):
    """An OME-Zarr 0.5 image with two levels. With ``shards``, the chunks of a level
    are in one file, a shard, with its index at the end."""
    ome = {"version": "0.5", "multiscales": _multiscales(name, 2)} | (extra or {})
    group = zarr.open_group(str(folder), mode="w", zarr_format=3, attributes={"ome": ome})
    for level, pixels in enumerate((data, np.ascontiguousarray(data[::2, ::2]))):
        group.create_array(
            str(level), data=pixels, chunks=(64, 64), shards=(128, 128) if shards else None
        )


def _read(folder: Path | str, array: str = "0") -> np.ndarray:
    return np.asarray(zarr.open_array(f"{folder}/{array}", mode="r")[:])


@package.scan_task(
    outputs={
        "plate": {
            "promise": "exact",
            "type": "plate",
            "role": "plate",
            "name": "{plate_name}",
            "path": "{plate_name}.zarr",
            "description": "The plate of the raw folder.",
        },
        "well": {
            "promise": "maybe",
            "type": "well",
            "role": "well",
            "description": "One well for each well of the raw folder.",
        },
        "unit": {
            "promise": "maybe",
            "type": "auxiliary",
            "role": "unit",
            "description": "One unit for each field of view: the raw file to convert.",
        },
    }
)
def convert_init(dataset: Node, raw_path: str, plate_name: str):
    """Read a folder of raw files, and return the plate, its wells and one unit for
    each field of view."""
    if not Path(raw_path).is_dir():
        # Before the first write: a path with a mistake gives no empty plate (X1).
        raise ValueError(f"the raw folder {raw_path} does not exist")
    files = sorted(Path(raw_path).glob("*.npy"))
    plate = add_plate(dataset, plate_name, output="plate")
    if not (plate.folder / "zarr.json").exists():
        ome = {
            "version": "0.5",
            # The version also in the plate, as ngio writes it: ome-zarr-models warns
            # for a plate with none.
            "plate": {
                "name": plate_name,
                "rows": [],
                "columns": [],
                "wells": [],
                "version": "0.5",
            },
        }
        zarr.open_group(str(plate.folder), mode="w", zarr_format=3, attributes={"ome": ome})
    nodes: list[Any] = [plate]  # new nodes, and the dicts of the values
    wells = {}
    for file in files:
        match = RAW_FILE.match(file.name)
        if match is None:
            continue
        row, column, number = match.groups()
        if (row, column) not in wells:
            well = wells[(row, column)] = add_well(plate, row, column, output="well")
            if not (well.folder / "zarr.json").exists():
                ome = {"version": "0.5", "well": {"images": [], "version": "0.5"}}
                zarr.open_group(str(well.folder), mode="w", zarr_format=3, attributes={"ome": ome})
            nodes.append(well)
        stat = file.stat()
        # A text, and not a number of nanoseconds: the hash of a value follows RFC 8785,
        # which takes no integer above 2**53.
        modified = datetime.fromtimestamp(stat.st_mtime, UTC).isoformat()
        value = {"file": str(file), "size": stat.st_size, "modified": modified}
        nodes.append(
            add_value(wells[(row, column)], str(int(number)), value, output="unit", role="unit")
        )
    return nodes


@package.task(
    primary={
        "name": "unit",
        "accepts": {"type": "auxiliary", "role": "unit"},
        "description": "The field of view to convert.",
    },
    secondary={
        "well": {
            "accepts": {"type": "well"},
            "writable": True,
            "default": {"parent_of": "unit"},
            "description": "The well that gets the image.",
        }
    },
    outputs={
        "image": {
            "promise": "exact",
            "type": "image",
            "role": "image",
            "in": "well",
            "name": "{unit.name}",
            "path": "{unit.name}",
        }
    },
)
def convert_compute(unit: Node, well: Node, shards: bool = False):
    """Convert the raw file of one field of view to an image of its well. With
    ``shards``, the arrays of the image are sharded."""
    image = add_image(well, unit.name, output="image")
    if unit.value is None:
        raise ValueError(f"the unit {unit.name} has no value")
    _write_pyramid(image.folder, unit.name, np.load(unit.value["file"]), shards=shards)
    return [image]


def _label(mask: np.ndarray) -> np.ndarray:
    """The connected parts of a mask, with 4 neighbours."""
    labels = np.zeros(mask.shape, dtype="uint32")
    count = 0
    for start in zip(*np.nonzero(mask), strict=True):
        if labels[start]:
            continue
        count += 1
        labels[start] = count
        todo = [start]
        while todo:
            y, x = todo.pop()
            for near in ((y - 1, x), (y + 1, x), (y, x - 1), (y, x + 1)):
                inside = 0 <= near[0] < mask.shape[0] and 0 <= near[1] < mask.shape[1]
                if inside and mask[near] and not labels[near]:
                    labels[near] = count
                    todo.append(near)
    return labels


@package.task(
    primary={
        "name": "image",
        "accepts": {"type": "image", "role": "image"},
        "writable": True,
        "description": "The image to segment.",
    },
    outputs={
        "label": {
            "promise": "exact",
            "type": "label",
            "role": "label",
            "in": "image",
            "name": "{label_name}",
            "path": "labels/{label_name}",
        },
        "roi_table": {
            "promise": "exact",
            "type": "table",
            "role": "table",
            "in": "image",
            "name": "{label_name}_ROI_table",
            "path": "tables/{label_name}_ROI_table",
        },
    },
)
def segment(
    image: Node,
    label_name: str,
    threshold: Annotated[float, Field(gt=0, lt=1)] = 0.5,
    min_size: Annotated[int, Field(ge=0)] = 4,
):
    """Segment the bright objects of an image. ``threshold`` is a part of the range of
    the image, from 0 to 1. Also writes the box of each object as a masking ROI table,
    ``<label_name>_ROI_table``."""
    label = add_label(image, label_name, output="label")  # reads the list first
    rois = add_table(image, f"{label_name}_ROI_table", output="roi_table")
    data = _read(image.folder).astype("float64")
    low, high = float(data.min()), float(data.max())
    labels = _label(data > low + threshold * (high - low))
    sizes = np.bincount(labels.ravel())
    small = np.nonzero(sizes < min_size)[0]
    labels[np.isin(labels, small)] = 0
    _write_pyramid(label.folder, label_name, labels, {"image-label": {"version": "0.5"}})
    _write_masking_roi_table(rois.folder, labels, label_name, _pixel_size(image.folder))
    return [label, rois]


def _pixel_size(folder: Path) -> tuple[float, float]:
    """The size of a pixel of level 0, in y and x: the scale of the first dataset."""
    ome: Any = zarr.open_group(str(folder), mode="r").attrs["ome"]
    multiscale = ome["multiscales"][0]
    names = [axis["name"] for axis in multiscale["axes"]]
    scale = next(
        one["scale"]
        for one in multiscale["datasets"][0]["coordinateTransformations"]
        if one["type"] == "scale"
    )
    return scale[names.index("y")], scale[names.index("x")]


def _write_masking_roi_table(
    folder: Path, labels: np.ndarray, label_name: str, pixel: tuple[float, float]
) -> None:
    """The box of each object of a label, in micrometres from the origin of the image:
    a masking ROI table of the ngio table specification (v1), in AnnData on Zarr v3, as
    ngio 1.1 writes it. This package has no ngio; ``tests/test_valid_ome_zarr.py`` reads
    the table with ngio. A 2D image has ``z_micrometer`` 0 and ``len_z_micrometer`` 1."""
    columns = [
        "x_micrometer",
        "y_micrometer",
        "z_micrometer",
        "len_x_micrometer",
        "len_y_micrometer",
        "len_z_micrometer",
    ]
    ids = [int(one) for one in np.unique(labels) if one > 0]
    rows = []
    for one in ids:
        ys, xs = np.nonzero(labels == one)
        y0, x0 = ys.min(), xs.min()
        height, width = ys.max() - y0 + 1, xs.max() - x0 + 1
        rows.append([x0 * pixel[1], y0 * pixel[0], 0.0, width * pixel[1], height * pixel[0], 1.0])
    matrix = np.array(rows, dtype="float64").reshape(len(ids), len(columns))

    def encoded(kind: str, version: str) -> dict[str, Any]:
        return {"encoding-type": kind, "encoding-version": version}

    attributes = encoded("anndata", "0.1.0") | {
        "backend": "anndata_v1",
        "index_key": "label",
        "index_type": "int",
        "table_version": "1",
        "type": "masking_roi_table",
        "region": {"path": f"../labels/{label_name}"},
        "instance_key": "label",
    }
    group = zarr.open_group(str(folder), mode="w", zarr_format=3, attributes=attributes)
    group.create_array("X", data=matrix, attributes=encoded("array", "0.2.0"))

    def index(holder, name: str, values: list[str]) -> None:
        nullable = holder.create_group(
            name, attributes={"na-value": "NaN"} | encoded("nullable-string-array", "0.1.0")
        )
        strings = np.array(values, dtype=object)
        nullable.create_array(
            "values",
            shape=strings.shape,
            dtype=str,
            attributes=encoded("string-array", "0.2.0"),
        )[:] = strings
        nullable.create_array(
            "mask", data=np.zeros(len(values), dtype=bool), attributes=encoded("array", "0.2.0")
        )

    obs = group.create_group(
        "obs", attributes={"column-order": [], "_index": "label"} | encoded("dataframe", "0.2.0")
    )
    index(obs, "label", [str(one) for one in ids])
    var = group.create_group(
        "var", attributes={"column-order": [], "_index": "_index"} | encoded("dataframe", "0.2.0")
    )
    index(var, "_index", columns)
    for name in ("layers", "obsm", "obsp", "uns", "varm", "varp"):
        group.create_group(name, attributes=encoded("dict", "0.1.0"))


def _write_table(folder: Path, columns: dict[str, np.ndarray]) -> None:
    attributes: dict[str, Any] = {"table": {"version": "example-1", "columns": list(columns)}}
    group = zarr.open_group(str(folder), mode="w", zarr_format=3, attributes=attributes)
    for name, values in columns.items():
        group.create_array(name, data=np.asarray(values))


def _read_table(folder: Path | str) -> dict[str, np.ndarray]:
    table: Any = zarr.open_group(str(folder), mode="r").attrs["table"]
    return {name: _read(folder, name) for name in table["columns"]}


@package.task(
    primary={
        "name": "image",
        "accepts": {"type": "image", "role": "image"},
        "writable": True,
        "description": "The image to measure.",
    },
    secondary={
        "label": {"accepts": {"type": "label"}, "description": "The label that names the objects."}
    },
    outputs={
        "table": {
            "promise": "exact",
            "type": "table",
            "role": "table",
            "in": "image",
            "name": "{table_name}",
            "path": "tables/{table_name}",
        }
    },
)
def measure(image: Node, label: Node, table_name: str):
    """Measure the area and the mean intensity of each object of a label."""
    data, labels = _read(image.folder).astype("float64"), _read(label.folder)
    area = np.bincount(labels.ravel())
    total = np.bincount(labels.ravel(), weights=data.ravel())
    ids = np.nonzero(area)[0]
    ids = ids[ids > 0]
    table = add_table(image, table_name, output="table")
    _write_table(
        table.folder,
        {
            "label": ids.astype("uint32"),
            "area": area[ids].astype("uint32"),
            "mean_intensity": (total[ids] / area[ids]).astype("float32"),
        },
    )
    return [table]


@package.task(
    primary={
        "name": "well",
        "accepts": {"type": "well"},
        "writable": True,
        "description": "The well that gets the table.",
    },
    secondary={
        "tables": {
            "accepts": {"type": "table"},
            "many": True,
            "description": "The tables of the images of the well.",
        }
    },
    outputs={
        "table": {
            "promise": "exact",
            "type": "table",
            "role": "table",
            "in": "well",
            "name": "{table_name}",
            "path": "tables/{table_name}",
        }
    },
)
def well_table(well: Node, tables: list[Node], table_name: str):
    """Join the tables of the images of a well in one table of the well."""
    parts = [(Path(one.path).parts[-3], _read_table(one.folder)) for one in tables]
    columns = {
        name: np.concatenate([part[name] for _, part in parts])
        for name in ("label", "area", "mean_intensity")
    }
    columns["image"] = np.concatenate(
        [np.full(len(part["label"]), int(image), dtype="uint32") for image, part in parts]
    )
    table = add_table(well, table_name, output="table")
    _write_table(table.folder, columns)
    return [table]
