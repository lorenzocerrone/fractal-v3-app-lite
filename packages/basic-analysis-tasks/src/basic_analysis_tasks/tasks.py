"""The tasks. Each one follows the contract of docs/task.md: it creates new nodes only,
and returns one changeset for each new node.

A task writes a node with the functions of ngio that take the folder of the node:
``derive_label`` and ``write_table`` of the modules, and not the methods of a
container. A method of a container also writes the name of the new node in the list
of its parent, and that list is of the apply: a node that a list names is a node that
exists, for the task library and for the harness.
"""

from pathlib import PurePosixPath
from typing import Annotated, Literal

import ngio
import numpy as np
import pandas as pd
from fractal_task_lib import Field, Node, Package, add_label, add_table, warn
from ngio.images import derive_label
from ngio.tables import FeatureTable, open_table, write_table
from pydantic import BaseModel, ConfigDict, model_validator
from skimage.filters import threshold_otsu
from skimage.measure import label as connected_components
from skimage.measure import regionprops_table
from skimage.segmentation import relabel_sequential

package = Package("basic-analysis-tasks", "0.1.0", command="basic-analysis-tasks")


class Channel(BaseModel):
    """One channel of an image: by its label, by its wavelength id, or by its index.
    Exactly one of the three is given."""

    model_config = ConfigDict(extra="forbid")

    label: Annotated[
        str | None, Field(description="The name of the channel in the image, such as DAPI or 488.")
    ] = None
    wavelength_id: Annotated[
        str | None,
        Field(
            description="The wavelength id of the channel, as the microscope names it, such as "
            "A01_C01."
        ),
    ] = None
    index: Annotated[
        Annotated[int, Field(ge=0)] | None,
        Field(description="The place of the channel in the image: 0 is the first."),
    ] = None

    @model_validator(mode="after")
    def _one_is_given(self):
        given = [self.label, self.wavelength_id, self.index]
        if sum(one is not None for one in given) != 1:
            raise ValueError("give exactly one of label, wavelength_id and index")
        return self

    def index_in(self, container: ngio.OmeZarrContainer) -> int:
        if self.index is not None:
            if self.index >= container.num_channels:
                raise ValueError(
                    f"no channel {self.index}: the image has {container.num_channels} channels"
                )
            return self.index
        try:
            return container.get_channel_idx(
                channel_label=self.label, wavelength_id=self.wavelength_id
            )
        except Exception as error:
            raise ValueError(
                f"no channel {self.label or self.wavelength_id!r}: the image has the "
                f"channels {container.channel_labels}"
            ) from error


def _space(image: ngio.Image) -> tuple[str, ...]:
    """The axes of space of an image, in the order z, y, x."""
    return tuple(name for name in ("z", "y", "x") if image.has_axis(name))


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
        }
    },
)
def threshold_segmentation(
    image: Node,
    label_name: Annotated[
        str,
        Field(
            description="The name of the new label, at labels/<name> of the image. Two "
            "segmentations of one image need two names."
        ),
    ],
    channel: Annotated[
        Channel,
        Field(
            description='The channel to segment: by its name, {"label": "DAPI"}, by its '
            'wavelength id, or by its place, {"index": 0} for the first.'
        ),
    ] = Channel(index=0),
    threshold: Annotated[
        Annotated[float, Field(ge=0)] | None,
        Field(
            description="The intensity above which a pixel is part of an object, in the raw "
            "values of the image and not a fraction: from 0 to 65535 for an image of 16 bits. "
            "None: the method of Otsu chooses one for each image."
        ),
    ] = None,
    min_size: Annotated[
        int,
        Field(
            ge=0,
            description="The smallest object that is kept, in pixels (voxels in 3D): a smaller "
            "one is removed. 0 keeps every object.",
            json_schema_extra={"unit": "pixels"},
        ),
    ] = 16,
    connectivity: Annotated[
        Literal[1, 2, 3],
        Field(
            description="How two pixels above the threshold touch to be one object: 1, by a "
            "side; 2, also by a corner in 2D, or by an edge in 3D; 3, also by a corner in 3D "
            "(in 2D, the same as 2)."
        ),
    ] = 1,
):
    """Segment the bright objects of one channel of an image, in 2D or in 3D. An
    object is a connected group of pixels above ``threshold``; with no threshold, the
    method of Otsu gives one for each image. An object with less than ``min_size``
    pixels is removed."""
    label = add_label(image, label_name, output="label")  # reads the list first
    container = ngio.open_ome_zarr_container(image.folder, mode="r")
    source = container.get_image()
    data = source.get_as_numpy(
        channel_selection=channel.index_in(container), axes_order=_space(source)
    )
    if threshold is None:
        low, high = float(data.min()), float(data.max())
        threshold = float(threshold_otsu(data)) if high > low else high
    mask = data > threshold
    labels: np.ndarray = np.asarray(
        connected_components(mask, connectivity=min(connectivity, mask.ndim))
    )
    if min_size > 1:
        small = np.bincount(labels.ravel()) < min_size
        labels[small[labels]] = 0
        labels = np.asarray(relabel_sequential(labels)[0])
    if labels.max() == 0:
        warn(f"no object above {threshold:g} in {image.path}")
    derive_label(store=label.folder, ref_image=source, name=label_name)
    written = ngio.open_label(label.folder)
    written.set_array(labels.astype(written.dtype), axes_order=_space(source))
    written.consolidate(mode="auto")
    return [label]


PROPERTIES = ("area", "centroid", "intensity_mean", "intensity_max", "intensity_min")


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
def measure_features(
    image: Node,
    label: Node,
    table_name: Annotated[
        str, Field(description="The name of the new feature table, at tables/<name> of the image.")
    ],
):
    """Measure each object of a label: its size and its place, in the units of the
    image, and the mean, the largest and the smallest intensity in each channel. The
    result is a feature table with one row for each object."""
    table = add_table(image, table_name, output="table")
    container = ngio.open_ome_zarr_container(image.folder, mode="r")
    labels_of = ngio.open_label(label.folder, mode="r")
    # The image at the level of the label, so that the two have one shape.
    source = container.get_image(pixel_size=labels_of.pixel_size)
    axes = _space(source)
    labels = labels_of.get_as_numpy(axes_order=axes)
    channels = container.channel_labels or [str(i) for i in range(container.num_channels)]
    intensity = source.get_as_numpy(axes_order=(*axes, "c"))
    size = labels_of.pixel_size
    spacing = tuple({"z": size.z, "y": size.y, "x": size.x}[name] for name in axes)
    measured = regionprops_table(
        labels, intensity_image=intensity, properties=("label", *PROPERTIES), spacing=spacing
    )
    frame = pd.DataFrame(measured)
    names = {}
    for column in frame.columns:
        stem, _, last = column.rpartition("-")
        if stem == "centroid":
            names[column] = f"centroid_{axes[int(last)]}"
        elif stem.startswith("intensity_"):
            names[column] = f"{channels[int(last)]}_{stem}"
    frame = frame.rename(columns=names).astype({"label": "int64"}).set_index("label")
    frame = frame.astype(np.float32)
    write_table(table.folder, FeatureTable(frame, reference_label=label.name))
    return [table]


def _place(plate: Node, table: Node) -> tuple[str, int, str]:
    """The row, the column and the path in its well of the image of a table:
    ``<plate>/<row>/<column>/<image>/tables/<name>``."""
    parts = PurePosixPath(table.path).relative_to(plate.path).parts
    if len(parts) != 5 or parts[3] != "tables" or not parts[1].isdigit():
        raise ValueError(f"{table.path} is not a table of an image of the plate {plate.path}")
    return parts[0], int(parts[1]), parts[2]


@package.task(
    primary={
        "name": "plate",
        "accepts": {"type": "plate", "role": "plate"},
        "writable": True,
        "description": "The plate that gets the table.",
    },
    secondary={
        "tables": {
            "accepts": {"type": "table"},
            "many": True,
            "description": "The feature tables of the images of the plate.",
        }
    },
    outputs={
        "table": {
            "promise": "exact",
            "type": "table",
            "role": "table",
            "in": "plate",
            "name": "{table_name}",
            "path": "tables/{table_name}",
        }
    },
)
def plate_table(
    plate: Node,
    tables: list[Node],
    table_name: Annotated[
        str, Field(description="The name of the new table, at tables/<name> of the plate.")
    ],
):
    """Join the feature tables of the images of a plate in one feature table of the
    plate, in Parquet: one row for each object, with the columns ``row``, ``column`` and
    ``path_in_well`` of the ngio table specification first, then ``label`` and the
    features. The table belongs to no image: it has no region. The explorer of feature
    tables reads it in one read of each column, where the image tables take one read
    each."""
    table = add_table(plate, table_name, output="table")
    frames = []
    for one in sorted(tables, key=lambda node: node.path):
        row, column, path_in_well = _place(plate, one)
        source = open_table(one.folder, mode="r")
        if source.table_type() != "feature_table":
            raise ValueError(f"{one.path} is a {source.table_type()}, not a feature table")
        frame = source.dataframe
        index = frame.index.name or "label"
        frame = frame.reset_index().rename(columns={"index": index})
        frame.insert(0, "row", row)
        frame.insert(1, "column", np.int32(column))
        frame.insert(2, "path_in_well", path_in_well)
        frames.append((one.path, index, frame))
    if not frames:
        raise ValueError(f"no feature table of an image of {plate.path}")
    indexes = {index for _, index, _ in frames}
    if len(indexes) > 1:
        raise ValueError(f"the tables have different indexes: {sorted(indexes)}")
    columns = [set(frame.columns) for _, _, frame in frames]
    if any(names != columns[0] for names in columns):
        warn("the tables have different columns: a missing value is empty in the plate table")
    joined = pd.concat([frame for _, _, frame in frames], ignore_index=True, sort=False)
    write_table(table.folder, FeatureTable(joined.set_index(indexes.pop())), backend="parquet")
    return [table]


@package.task(
    primary={
        "name": "image",
        "accepts": {"type": "image", "role": "image"},
        "writable": True,
        "description": "The image of the objects.",
    },
    secondary={
        "table": {
            "accepts": {"type": "table"},
            "description": "The feature table of the objects.",
        }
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
def classify(
    image: Node,
    table: Node,
    column: Annotated[
        str,
        Field(
            description="The feature that gives the class: a column of the table, such as area "
            "or DAPI_intensity_mean."
        ),
    ],
    threshold: Annotated[
        float,
        Field(
            description="The value of the column above which an object is high; at or below "
            "it, low. In the units of the column."
        ),
    ],
    table_name: Annotated[
        str, Field(description="The name of the new feature table, at tables/<name> of the image.")
    ],
):
    """Classify each object by one feature: the class is ``high`` when ``column`` is
    above ``threshold``, else ``low``. The result is a new feature table: the features
    of ``table`` and the column ``class``. A task creates nodes only: ``table`` stays as
    it is."""
    new = add_table(image, table_name, output="table")
    source = open_table(table.folder, mode="r")
    if source.table_type() != "feature_table":
        raise ValueError(f"{table.path} is a {source.table_type()}, not a feature table")
    frame = source.dataframe.copy()
    if column not in frame.columns:
        raise ValueError(f"{table.path} has no column {column!r}: it has {list(frame.columns)}")
    frame["class"] = np.where(frame[column].to_numpy() > threshold, "high", "low")
    reference = getattr(source, "reference_label", None)
    write_table(new.folder, FeatureTable(frame, reference_label=reference))
    return [new]
