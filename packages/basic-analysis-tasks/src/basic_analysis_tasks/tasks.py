"""The tasks. Each one follows the contract of docs/task.md: it creates new nodes only,
and returns one changeset for each new node.

A task writes a node with the functions of ngio that take the folder of the node:
``derive_label`` and ``write_table`` of the modules, and not the methods of a
container. A method of a container also writes the name of the new node in the list
of its parent, and that list is of the apply: a node that a list names is a node that
exists, for the task library and for the harness.
"""

from typing import Annotated, Literal

import ngio
import numpy as np
import pandas as pd
from fractal_task_lib import Field, Node, Package, add_label, add_table, warn
from ngio.images import derive_label
from ngio.tables import FeatureTable, write_table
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

    label: str | None = None
    wavelength_id: str | None = None
    index: Annotated[int, Field(ge=0)] | None = None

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
    label_name: str,
    channel: Channel = Channel(index=0),
    threshold: Annotated[float, Field(ge=0)] | None = None,
    min_size: Annotated[int, Field(ge=0)] = 16,
    connectivity: Literal[1, 2, 3] = 1,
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
def measure_features(image: Node, label: Node, table_name: str):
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
