"""The tasks. Each one follows the contract of docs/task.md: it creates new nodes only,
and returns one changeset for each new node.

The projection is two tasks, as the conversion and as the init and the compute of
``fractal-tasks-core``: the first writes the new plate, its wells and one unit for each
image to project; the second projects the image of one unit.

The registration is three, as in ``fractal-tasks-core``, in 2D: the shift of each field
of an image against the image of the reference acquisition in its well; for each well,
the region of each field that every acquisition covers; and each image cropped to it.
"""

from pathlib import PurePosixPath
from typing import Annotated, Any, Literal

import dask.array as da
import ngio
import numpy as np
import pandas as pd
from fractal_task_lib import (
    Field,
    New,
    Node,
    Package,
    add_image,
    add_plate,
    add_table,
    add_value,
    add_well,
)
from ngio.tables import GenericTable, RoiTable, open_table, write_table
from ngio.tables.v1._generic_table import GenericTableMeta
from scipy.ndimage import gaussian_filter, laplace
from skimage.registration import phase_cross_correlation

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
        acquisition = _acquisition(image)
        if (row, column) not in wells:
            well = wells[(row, column)] = add_well(new, row, column, output="well")
            ngio.create_empty_well(well.folder, ngff_version="0.5")
            nodes.append(well)
        value = {"source": image.path, "acquisition": acquisition}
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
    # The ROI tables of the source, with one z plane: which ones depends on the source.
    other_outputs=True,
)
def project_compute(unit: Node, well: Node, method: Method = "mip"):
    """Project the image of a unit along z, with ``method``: the largest value (mip),
    the mean, the smallest value or the sum (the last two in float32). The new image
    has one z plane, the channels, the levels and the acquisition of the source, and its
    ROI tables with one z plane; none of its labels and other tables."""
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
    acquisition = unit.value.get("acquisition")
    values = {} if acquisition is None else {"acquisition": acquisition}
    new = add_image(well, unit.name, output="image", values=values)
    shape = list(image.shape)
    shape[at] = 1
    container = source.derive_image(new.folder, shape=shape, dtype=dtype, ngff_version="0.5")
    target = container.get_image()
    target.set_array(projected)
    target.consolidate(mode="auto")
    return [new, *_copy_roi_tables(source, new, z=image.pixel_size.z)]


def _acquisition(image: Node) -> int | None:
    """The acquisition of an image of a well, from the list of the well."""
    path = PurePosixPath(image.path)
    well = ngio.open_ome_zarr_well(f"{image.dataset_folder}/{path.parent}", mode="r")
    return well.get_image_acquisition_id(path.name)


def _copy_roi_tables(source: ngio.OmeZarrContainer, image: New, z: float | None) -> list[New]:
    """The ROI tables of ``source`` as new tables of ``image``; with ``z``, each ROI has
    one z plane of that size."""
    nodes = []
    for name in source.list_roi_tables():
        rois = source.get_roi_table(name).rois()
        if z is not None:
            rois = [roi.update_slice("z", (0.0, z)) for roi in rois]
        table = add_table(image, name)
        write_table(table.folder, RoiTable(rois))
        nodes.append(table)
    return nodes


# The registration ----------------------------------------------------------------

FIELDS = "FOV_ROI_table"
"""The ROI table of the fields of view: the registration finds one shift for each."""


def _by_field() -> GenericTableMeta:
    """The metadata of a table of the registration, one row for each field.

    ngio writes the type of a generic table (`type`, `table_version`) only when the
    table has its metadata: with none, the group says its backend alone, and a reader
    that goes by the ngio table specification does not know the table.
    """
    return GenericTableMeta(index_key="field", index_type="str")


def _plane(image: ngio.Image, roi, channel: int) -> np.ndarray:
    """One channel of one ROI of a 2D image (with one z plane or none), as (y, x)."""
    data = np.squeeze(np.asarray(image.get_roi(roi, channel_selection=channel)))
    if data.ndim != 2:
        raise ValueError(f"the registration is in 2D, and a field has the shape {data.shape}")
    return data


def _rescaled(data: np.ndarray) -> np.ndarray:
    """The intensities between the quantiles 0 and 0.99, to 0..1: a few bright pixels do
    not lead the correlation."""
    low, high = (float(one) for one in np.quantile(data, (0.0, 0.99)))
    return np.clip((data.astype("float32") - low) / max(high - low, 1.0), 0.0, 1.0)


@package.task(
    primary={
        "name": "image",
        "accepts": {"type": "image", "role": "image"},
        "writable": True,
        "description": "The image to register: an image of a well, not of the reference.",
    },
    secondary={
        "reference": {
            "accepts": {"type": "image"},
            "description": "The image of the reference acquisition in the same well.",
        }
    },
    outputs={
        "table": {
            "promise": "exact",
            "type": "table",
            "role": "table",
            "in": "image",
            "name": "registration",
            "path": "tables/registration",
            "description": "The shift of each field, in micrometres.",
        }
    },
)
def calculate_registration(
    image: Node, reference: Node, channel: str, level: Annotated[int, Field(ge=0)] = 1
):
    """For each field of view, the shift of ``image`` against ``reference``, by phase
    correlation on the channel ``channel`` (its label) at the level ``level``. In 2D.
    The result is the table ``registration`` of the image: one row for each field,
    ``translation_y`` and ``translation_x`` in micrometres. The field moved by its
    translation is on the reference."""
    table = add_table(image, "registration", output="table")
    moving_of = ngio.open_ome_zarr_container(image.folder, mode="r")
    reference_of = ngio.open_ome_zarr_container(reference.folder, mode="r")
    moving = moving_of.get_image(path=str(level))
    fixed = reference_of.get_image(path=str(level))
    moving_channel = moving_of.get_channel_idx(channel_label=channel)
    fixed_channel = reference_of.get_channel_idx(channel_label=channel)
    fields = {roi.name: roi for roi in moving_of.get_roi_table(FIELDS).rois()}
    rows = {}
    for roi in reference_of.get_roi_table(FIELDS).rois():
        if roi.name not in fields:
            raise ValueError(f"{image.path} has no field {roi.name}")
        shift, _, _ = phase_cross_correlation(
            _rescaled(_plane(fixed, roi, fixed_channel)),
            _rescaled(_plane(moving, fields[roi.name], moving_channel)),
        )
        size = fixed.pixel_size
        rows[roi.name] = {
            "translation_y": float(shift[0]) * size.y,
            "translation_x": float(shift[1]) * size.x,
        }
    frame = pd.DataFrame.from_dict(rows, orient="index")
    frame.index.name = "field"
    write_table(table.folder, GenericTable(frame, meta=_by_field()))
    return [table]


@package.task(
    primary={
        "name": "well",
        "accepts": {"type": "well", "role": "well"},
        "writable": True,
        "description": "The well whose images are registered to each other.",
    },
    secondary={
        "tables": {
            "accepts": {"type": "table"},
            "many": True,
            "description": "The registration tables of the images of the well.",
        }
    },
    outputs={
        "table": {
            "promise": "exact",
            "type": "table",
            "role": "table",
            "in": "well",
            "name": "registration_consensus",
            "path": "tables/registration_consensus",
            "description": "For each field, the region that every acquisition covers.",
        }
    },
)
def registration_consensus(well: Node, tables: list[Node]):
    """For each field, the region that every acquisition of the well covers, in the
    place of the reference: from the largest shift to the smallest, the reference
    counting as no shift. The table ``registration_consensus`` of the well has one row
    for each field: ``start_y``, ``start_x`` (from the start of the field, 0 or more)
    and ``end_y``, ``end_x`` (from the end of the field, 0 or less), in micrometres."""
    table = add_table(well, "registration_consensus", output="table")
    if not tables:
        raise ValueError(f"no registration table of an image of {well.path}")
    shifts = pd.concat(
        [open_table(one.folder, mode="r").dataframe for one in tables], keys=range(len(tables))
    )
    rows = {}
    for field, one in shifts.groupby(level=1):
        y = one["translation_y"].to_numpy(dtype="float64")
        x = one["translation_x"].to_numpy(dtype="float64")
        rows[field] = {
            "start_y": max(0.0, float(y.max())),
            "start_x": max(0.0, float(x.max())),
            "end_y": min(0.0, float(y.min())),
            "end_x": min(0.0, float(x.min())),
        }
    frame = pd.DataFrame.from_dict(rows, orient="index")
    frame.index.name = "field"
    write_table(table.folder, GenericTable(frame, meta=_by_field()))
    return [table]


@package.task(
    primary={
        "name": "image",
        "accepts": {"type": "image", "role": "image"},
        "description": "The image to register.",
    },
    secondary={
        "well": {
            "accepts": {"type": "well"},
            "writable": True,
            "default": {"parent_of": "image"},
            "description": "The well that gets the registered image.",
        },
        "consensus": {
            "accepts": {"type": "table"},
            "description": "The table of the consensus of the well.",
        },
        "registration": {
            "accepts": {"type": "table"},
            "optional": True,
            "description": "The registration table of the image; none for the reference.",
        },
    },
    outputs={
        "image": {
            "promise": "exact",
            "type": "image",
            "role": "image",
            "in": "well",
            "name": "{image.name}_registered",
            "path": "{image.name}_registered",
        }
    },
    # The ROI tables of the source.
    other_outputs=True,
)
def apply_registration(image: Node, well: Node, consensus: Node, registration: Node | None = None):
    """Write the image registered: each field of view holds the region of the
    consensus, read at the place of the field moved by the shift of the image (none
    for the reference), and 0 around it. The new image has the shape, the channels, the
    levels, the acquisition and the ROI tables of the source."""
    name = PurePosixPath(image.path).name
    acquisition = ngio.open_ome_zarr_well(well.folder, mode="r").get_image_acquisition_id(name)
    values = {} if acquisition is None else {"acquisition": acquisition}
    new = add_image(well, f"{name}_registered", output="image", values=values)
    source = ngio.open_ome_zarr_container(image.folder, mode="r")
    level = source.get_image()
    data = level.get_as_numpy()
    out = np.zeros_like(data)
    size = level.pixel_size
    axes = level.axes
    at_y, at_x = axes.index("y"), axes.index("x")
    regions = open_table(consensus.folder, mode="r").dataframe
    shifts = (
        open_table(registration.folder, mode="r").dataframe if registration is not None else None
    )
    for roi in source.get_roi_table(FIELDS).rois():
        if roi.name not in regions.index:
            raise ValueError(f"the consensus has no field {roi.name}")
        box = {
            axis: (round(part.start), round(part.stop))
            for axis, part in roi.to_slicing_dict(pixel_size=size).items()
            if axis in ("y", "x")
        }
        region = regions.loc[roi.name]
        shift = (
            shifts.loc[roi.name] if shifts is not None else {"translation_y": 0, "translation_x": 0}
        )
        # In pixels of the first level: where the field writes, and where it reads.
        start_y = box["y"][0] + round(region["start_y"] / size.y)
        start_x = box["x"][0] + round(region["start_x"] / size.x)
        stop_y = box["y"][1] + round(region["end_y"] / size.y)
        stop_x = box["x"][1] + round(region["end_x"] / size.x)
        dy = round(shift["translation_y"] / size.y)
        dx = round(shift["translation_x"] / size.x)
        if stop_y <= start_y or stop_x <= start_x:
            continue  # the cycles share no region of this field
        write = [slice(None)] * data.ndim
        read = [slice(None)] * data.ndim
        write[at_y], write[at_x] = slice(start_y, stop_y), slice(start_x, stop_x)
        read[at_y], read[at_x] = slice(start_y - dy, stop_y - dy), slice(start_x - dx, stop_x - dx)
        out[tuple(write)] = data[tuple(read)]
    container = source.derive_image(new.folder, ngff_version="0.5")
    target = container.get_image()
    target.set_array(out)
    target.consolidate(mode="auto")
    return [new, *_copy_roi_tables(source, new, z=None)]


# Smoothing and quality control ----------------------------------------------------


@package.task(
    primary={
        "name": "image",
        "accepts": {"type": "image", "role": "image"},
        "description": "The image to smooth.",
    },
    secondary={
        "well": {
            "accepts": {"type": "well"},
            "writable": True,
            "default": {"parent_of": "image"},
            "description": "The well that gets the smoothed image.",
        }
    },
    outputs={
        "image": {
            "promise": "exact",
            "type": "image",
            "role": "image",
            "in": "well",
            "name": "{image.name}_smooth",
            "path": "{image.name}_smooth",
        }
    },
    # The ROI tables of the source.
    other_outputs=True,
)
def gaussian_smoothing(image: Node, well: Node, sigma: Annotated[float, Field(gt=0)] = 1.0):
    """Smooth each channel of an image in y and x with a Gaussian of ``sigma``
    micrometres, into a new image ``<name>_smooth`` of the well. The new image has the
    type, the shape, the channels, the levels, the acquisition and the ROI tables of the
    source."""
    name = PurePosixPath(image.path).name
    acquisition = ngio.open_ome_zarr_well(well.folder, mode="r").get_image_acquisition_id(name)
    values = {} if acquisition is None else {"acquisition": acquisition}
    new = add_image(well, f"{name}_smooth", output="image", values=values)
    source = ngio.open_ome_zarr_container(image.folder, mode="r")
    level = source.get_image()
    data = level.get_as_numpy()
    size = level.pixel_size
    sigmas = [
        sigma / size.y if axis == "y" else sigma / size.x if axis == "x" else 0.0
        for axis in level.axes
    ]
    smoothed = gaussian_filter(data.astype("float32"), sigmas)
    if data.dtype.kind in "ui":
        limits = np.iinfo(data.dtype)
        smoothed = np.clip(np.rint(smoothed), limits.min, limits.max)
    container = source.derive_image(new.folder, ngff_version="0.5")
    target = container.get_image()
    target.set_array(smoothed.astype(data.dtype))
    target.consolidate(mode="auto")
    return [new, *_copy_roi_tables(source, new, z=None)]


@package.task(
    primary={
        "name": "image",
        "accepts": {"type": "image", "role": "image"},
        "writable": True,
        "description": "The image to check.",
    },
    outputs={
        "table": {
            "promise": "exact",
            "type": "table",
            "role": "table",
            "in": "image",
            "name": "qc",
            "path": "tables/qc",
            "description": "The scores and the verdict; the verdict also as free values.",
        }
    },
)
def quality_control(
    image: Node,
    channel: str,
    min_focus: Annotated[float, Field(ge=0)] = 0.0,
    max_saturated: Annotated[float, Field(ge=0, le=1)] = 0.01,
):
    """Score one channel (its label) of an image, at its first level: the focus, the
    variance of the Laplacian of the intensities divided by their 99th percentile, and
    the fraction of pixels at the largest value of the type. The image passes when the
    focus is at least ``min_focus`` and the fraction at most ``max_saturated``. The
    table ``qc`` of the
    image has one row; the node of the table has the free values ``qc_pass``,
    ``focus`` and ``saturated``, for a selection: ``has_derived`` on the step of this
    task, ``where values.qc_pass`` is true."""
    container = ngio.open_ome_zarr_container(image.folder, mode="r")
    level = container.get_image()
    data = np.squeeze(
        np.asarray(level.get_as_numpy(channel_selection=container.get_channel_idx(channel)))
    )
    top = np.iinfo(data.dtype).max if data.dtype.kind in "ui" else float(data.max())
    # Scaled by the 99th percentile of the image: the focus does not depend on how
    # bright the image is.
    bright = max(float(np.quantile(data, 0.99)), 1.0)
    focus = float(laplace(data.astype("float32") / bright).var())
    saturated = float(np.mean(data == top)) if data.dtype.kind in "ui" else 0.0
    passed = focus >= min_focus and saturated <= max_saturated
    values = {"qc_pass": passed, "focus": focus, "saturated": saturated}
    table = add_table(image, "qc", output="table", values=values)
    frame = pd.DataFrame([values], index=pd.Index([PurePosixPath(image.path).name], name="image"))
    write_table(table.folder, GenericTable(frame))
    return [table]
