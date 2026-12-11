"""The task. It follows the contract of docs/task.md: it creates new nodes only, and
returns one changeset for each new node.

A minimal segmentation with Cellpose-SAM (``cellpose>=4``): one or two channels, at one
level of the image, in 2D. The model is the default of Cellpose 4 (``cpsam_v2`` in
4.2), that Cellpose downloads to ``~/.cellpose/models`` at its first use.
"""

from functools import cache
from typing import Annotated, Any

import ngio
import numpy as np
from fractal_task_lib import Field, Node, Package, add_label, warn
from ngio.images import derive_label

package = Package("cellpose-tasks", "0.1.0", command="cellpose-tasks")


@cache
def _model() -> Any:
    """The model of Cellpose-SAM, on the GPU of the machine when there is one (CUDA,
    or MPS on a Mac), else on the CPU. Loaded once for each process."""
    # Only in the environment cellpose-tasks: the environment of the type check (dev)
    # has no torch.
    from cellpose import core, models  # pyright: ignore[reportMissingImports]

    return models.CellposeModel(gpu=core.use_gpu())


def _plane(image: ngio.Image, channel: int) -> np.ndarray:
    """One channel of a 2D image (one z plane, or none), as (y, x)."""
    data = np.squeeze(np.asarray(image.get_as_numpy(channel_selection=channel)))
    if data.ndim != 2:
        raise ValueError(f"the segmentation is in 2D, and the image has the shape {data.shape}")
    return data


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
def cellpose_segmentation(
    image: Node,
    label_name: str,
    channel: str,
    second_channel: str | None = None,
    level: Annotated[int, Field(ge=0)] = 1,
    diameter: Annotated[float, Field(gt=0)] | None = None,
    flow_threshold: Annotated[float, Field(ge=0)] = 0.4,
    cellprob_threshold: float = 0.0,
):
    """Segment a 2D image with Cellpose-SAM, on the channel ``channel`` (its label),
    with ``second_channel`` as a second input when it is given (a cytoplasm under a
    nucleus, for example). The segmentation runs at the level ``level`` of the image,
    and the label has the size of that level, with its levels below. ``diameter`` is
    the size of an object in pixels of that level; with none, the model works at its
    own scale. ``flow_threshold`` and ``cellprob_threshold`` are those of Cellpose."""
    label = add_label(image, label_name, output="label")  # reads the list first
    container = ngio.open_ome_zarr_container(image.folder, mode="r")
    source = container.get_image(path=str(level))
    planes = [_plane(source, container.get_channel_idx(channel_label=channel))]
    if second_channel is not None:
        planes.append(_plane(source, container.get_channel_idx(channel_label=second_channel)))
    data = np.stack(planes, axis=-1)
    masks = _model().eval(
        data,
        channel_axis=-1,
        diameter=diameter,
        flow_threshold=flow_threshold,
        cellprob_threshold=cellprob_threshold,
    )[0]
    masks = np.asarray(masks)
    if masks.max() == 0:
        warn(f"no object in {image.path}")
    derive_label(store=label.folder, ref_image=source, name=label_name)
    written = ngio.open_label(label.folder)
    space = tuple(axis for axis in ("z", "y", "x") if source.has_axis(axis))
    shape = tuple(1 for axis in space if axis == "z") + masks.shape
    written.set_array(masks.reshape(shape).astype(written.dtype), axes_order=space)
    written.consolidate(mode="auto")
    return [label]
