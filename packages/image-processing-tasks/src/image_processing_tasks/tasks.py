"""The tasks. Each one follows the contract of docs/task.md: it creates new nodes only,
and returns one changeset for each new node.

The projection is two tasks, as the conversion and as the init and the compute of
``fractal-tasks-core``: the first writes the new plate, its wells and one unit for each
image to project; the second projects the image of one unit.
"""

from pathlib import PurePosixPath
from typing import Any, Literal

import dask.array as da
import ngio
from fractal_task_lib import Node, Package, add_image, add_plate, add_value, add_well

package = Package("image-processing-tasks", "0.1.0", command="image-processing-tasks")

Method = Literal["mip", "mean", "min", "sum"]
REDUCE = {"mip": da.max, "mean": da.mean, "min": da.min, "sum": da.sum}


@package.task(
    primary={
        "name": "plate",
        "accepts": {"type": "plate", "role": "plate"},
        "description": "The plate to project.",
    },
    secondary={
        "dataset": {
            # The root of the dataset: a collection with no role in its record.
            "accepts": {"type": "collection"},
            "writable": True,
            "default": {"parent_of": "plate"},
            "description": "The dataset that gets the new plate.",
        },
        # The images, and not the list of the plate: so the step waits for the steps
        # that write them, and runs again when one changes.
        "images": {
            "accepts": {"type": "image"},
            "many": True,
            "description": "The images of the plate to project.",
        },
    },
    outputs={
        "plate": {
            "promise": "exact",
            "type": "plate",
            "role": "plate",
            "in": "dataset",
            "name": "{output_plate_name}",
            "path": "{output_plate_name}.zarr",
            "description": "The projected plate.",
        },
        "well": {
            "promise": "maybe",
            "type": "well",
            "role": "well",
            "in": "dataset",
            "description": "One well for each well of the source.",
        },
        "unit": {
            "promise": "maybe",
            "type": "auxiliary",
            "role": "unit",
            "in": "dataset",
            "description": "One unit for each image of the source: what to project.",
        },
    },
)
def project_init(plate: Node, dataset: Node, images: list[Node], output_plate_name: str):
    """Write a new plate with the wells of the ``images`` of ``plate``, empty, and one
    unit for each image: the path of the image to project."""
    new = add_plate(dataset, output_plate_name, output="plate")
    ngio.create_empty_plate(new.folder, name=output_plate_name, ngff_version="0.5")
    nodes: list[Any] = [new]
    wells = {}
    for image in sorted(images, key=lambda one: one.path):
        parts = PurePosixPath(image.path).relative_to(plate.path).parts
        if len(parts) != 3:
            raise ValueError(f"{image.path} is not an image of a well of {plate.path}")
        row, column, name = parts
        if (row, column) not in wells:
            well = wells[(row, column)] = add_well(new, row, column, output="well")
            ngio.create_empty_well(well.folder, ngff_version="0.5")
            nodes.append(well)
        value = {"source": image.path}
        nodes.append(add_value(wells[(row, column)], name, value, output="unit", role="unit"))
    return nodes


@package.task(
    primary={
        "name": "unit",
        "accepts": {"type": "auxiliary", "role": "unit"},
        "description": "The image to project.",
    },
    secondary={
        "well": {
            "accepts": {"type": "well"},
            "writable": True,
            "default": {"parent_of": "unit"},
            "description": "The well that gets the projected image.",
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
def project_compute(unit: Node, well: Node, method: Method = "mip"):
    """Project the image of a unit along z, with ``method``: the largest value (mip),
    the mean, the smallest value or the sum (the last two in float32). The new image
    has one z plane, the channels and the levels of the source, and none of its labels
    and tables."""
    if unit.value is None:
        raise ValueError(f"the unit {unit.name} has no value")
    source = ngio.open_ome_zarr_container(f"{unit.dataset_folder}/{unit.value['source']}")
    image = source.get_image()
    if not image.has_axis("z"):
        raise ValueError(f"{unit.value['source']} has no axis z")
    axes = image.axes
    # Lazily, chunk by chunk: a well of a real plate does not fit in memory as one.
    data = image.get_as_dask()
    at = axes.index("z")
    # A mean and a sum have no place in the type of the source: in float32.
    dtype = "float32" if method in ("mean", "sum") else str(data.dtype)
    projected = REDUCE[method](data.astype(dtype), axis=at, keepdims=True)
    new = add_image(well, unit.name, output="image")
    shape = list(image.shape)
    shape[at] = 1
    container = source.derive_image(new.folder, shape=shape, dtype=dtype, ngff_version="0.5")
    target = container.get_image()
    target.set_array(projected)
    target.consolidate(mode="auto")
    return [new]
